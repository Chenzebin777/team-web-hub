"""Run saved weights in the upstream two-dimensional SCOPE simulation."""

import math
import os
import random
from contextlib import closing
from threading import Condition
import time
import traceback
from unittest.mock import patch


os.environ.setdefault("MPLBACKEND", "Agg")
os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
os.environ.setdefault("CUDA_VISIBLE_DEVICES", "")

DEFAULTS = dict(seed=14, obstacle_speed=.02, obstacles=7, delta=.06, horizon=400, fps=15)
BOUNDS = {
    "seed": (0, 9999), "obstacle_speed": (0, .06), "obstacles": (1, 12),
    "delta": (0, .21), "horizon": (10, 400), "fps": (1, 30),
}
INTEGER_PARAMETERS = {"seed", "obstacles", "horizon", "fps"}


def validate(params):
    result = DEFAULTS.copy()
    for key, value in params.items():
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            raise ValueError(f"参数必须为有限数值：{key}")
        low, high = BOUNDS[key]
        if not low <= value <= high:
            raise ValueError(f"参数超出范围：{key}")
        if key in INTEGER_PARAMETERS:
            if int(value) != value:
                raise ValueError(f"参数必须为整数：{key}")
            value = int(value)
        result[key] = value
    return result


def sample(frame, time_step, rewards):
    hunters, targets, obstacles = frame["hunters"], frame["targets"], frame["obstacles"]
    return {
        "step": frame["step"],
        "time": frame["step"] * time_step,
        "cost": frame["cost_per_agent"],
        "reward": frame["reward_sum"],
        "hunters": [hunter["pos"] for hunter in hunters],
        "targets": [target["pos"] for target in targets],
        "target_distance": [math.dist(hunter["pos"], targets[0]["pos"]) for hunter in hunters],
        "speed": [math.hypot(*hunter["vel"]) for hunter in hunters],
        "obstacle_clearance": [
            min(math.dist(hunter["pos"], obstacle["pos"]) - obstacle["radius"]
                for obstacle in obstacles) - hunter["radius"]
            for hunter in hunters
        ],
        "agent_reward": rewards.tolist(),
    }


def capture(env, step, total_cost, total_reward, counters):
    return {
        "step": step, "width": env.length, "height": env.width,
        "hunters": [
            {"pos": h.pos.tolist(), "vel": h.vel.tolist(),
             "radius": float(h.safe_radius), "sensor": float(h.L_sensor)}
            for h in env.hunters
        ],
        "targets": [
            {"pos": t.pos.tolist(), "interference": float(t.interference),
             "threshold": float(t.max_interference)}
            for t in env.targets
        ],
        "obstacles": [
            {"pos": o.pos.tolist(), "vel": o.vel.tolist(), "radius": float(o.radius)}
            for o in env.obstacles
        ],
        "jamming_radius": env.interference_radius,
        "cost_per_agent": total_cost / env.num_hunters,
        "reward_sum": total_reward,
        "global_collision_counter": int(env.collision_num),
        **counters,
    }


class ScopeRuntime:
    def __init__(self):
        self.lock = Condition()
        self.generation = 0
        self.pending = None
        self.paused = False
        self.ready = False
        self.view = {"status": "loading", "frame": None, "series": [], "result": None}

    def request_run(self, config):
        self.generation += 1
        self.pending = (self.generation, config)
        self.paused = False
        self.view.update(status="queued", config=config, frame=None, series=[], result=None)
        self.lock.notify_all()

    def cancel(self):
        self.generation += 1
        self.pending = None
        self.paused = False
        self.view["status"] = "stopped"
        self.lock.notify_all()

    def serve(self, checkpoint):
        try:
            import warnings
            import numpy as np
            import torch
            from envs.UAVEnv import UAVEnv
            import model.scope as scope
            from trainer.scope.dynamics_model import MultiAgentDynamicModel
            torch.set_num_threads(1)
            torch.set_num_interop_threads(1)
            warnings.filterwarnings("ignore", message="Creating a tensor from a list")
        except Exception:
            traceback.print_exc()
            with self.lock:
                self.view["status"] = "error"
            return
        with self.lock:
            self.ready = True
        while True:
            with self.lock:
                self.lock.wait_for(lambda: self.pending is not None)
                run_id, config = self.pending
                self.pending = None
            try:
                with closing(self.simulate(checkpoint, config, torch, np, scope, UAVEnv, MultiAgentDynamicModel)) as run:
                    for snapshot in run:
                        with self.lock:
                            if run_id != self.generation:
                                break
                            self.view.update(snapshot)
                            if self.paused and self.view["status"] == "running":
                                self.view["status"] = "paused"
                            self.lock.wait_for(lambda: not self.paused or run_id != self.generation)
                            if run_id != self.generation:
                                break
            except Exception:
                traceback.print_exc()
                with self.lock:
                    if run_id == self.generation:
                        self.view["status"] = "error"

    @staticmethod
    def simulate(checkpoint, config, torch, np, scope, environment, predictor_type):
        random.seed(config["seed"])
        np.random.seed(config["seed"])
        torch.manual_seed(config["seed"])
        env = environment(dim_actions=2, num_obstacle=config["obstacles"])
        obs_dim = next(iter(env.hunters_observation_space.values())).shape[0]
        dims = [obs_dim * 4] * env.num_hunters
        agent = scope.SCOPE(
            dims, sum(dims), env.num_hunters, 2, env, fc1=128, fc2=128,
            alpha=.0001, beta=.002, scenario="UAV_Round_up", chkpt_dir=str(checkpoint) + os.sep,
        )
        predictor = predictor_type(env.num_hunters, 5, obs_dim, 3, chkpt_dir=str(checkpoint), name="DLinear.pt")
        load = torch.load

        def load_weights(*args, **kwargs):
            return load(*args, **{**kwargs, "map_location": "cpu", "weights_only": True})

        with patch.object(torch, "load", load_weights):
            agent.load_checkpoint()
            predictor.load_model()
        obs, _ = env.reset()
        for obstacle in env.obstacles:
            speed = np.linalg.norm(obstacle.vel)
            obstacle.vel = obstacle.vel / max(speed, 1e-12) * config["obstacle_speed"]

        counters = {"strict_calls": 0, "qp_failures": 0, "strict_step": False}
        original_solve = scope.solve_joint_cbf

        def solve(*args, **kwargs):
            if kwargs.get("delta", 0) > 0:
                kwargs["delta"] = config["delta"]
                counters["strict_calls"] += 1
                counters["strict_step"] = True
            flag, actions = original_solve(*args, **kwargs)
            counters["qp_failures"] += int(not flag)
            return flag, actions

        rewards_per_agent = np.zeros(env.num_hunters)
        total_cost = total_reward = 0.
        frame = capture(env, 0, total_cost, total_reward, counters)
        frames = [frame]
        series = [sample(frame, env.time_step, rewards_per_agent)]
        yield {"status": "running", "frame": frame, "series": list(series)}
        with patch.object(scope, "solve_joint_cbf", solve):
            for step in range(1, config["horizon"] + 1):
                started = time.perf_counter()
                counters["strict_step"] = False
                with torch.no_grad():
                    predictions = predictor.update_and_predict(obs)
                    augmented = [np.concatenate([obs[i], predictions[i].reshape(-1)])
                                 for i in range(env.num_hunters)]
                    actions, modified = agent.agents_choose_action(augmented, step - 1, True)
                    target_actions = env.targets_choose_action()
                    obs, _, rewards, _, dones, costs = env.step(actions, target_actions, modified)
                if not all(np.isfinite(value).all() for value in (obs, rewards, costs)):
                    raise FloatingPointError("Simulation returned non-finite metrics")
                total_cost += float(np.sum(costs))
                total_reward += float(np.sum(rewards))
                rewards_per_agent += np.asarray(rewards)
                frame = capture(env, step, total_cost, total_reward, counters)
                frames.append(frame)
                series.append(sample(frame, env.time_step, rewards_per_agent))
                success = bool(any(dones))
                if success or step == config["horizon"]:
                    status = "success" if success else "timeout"
                    yield {"status": status, "frame": frame, "series": series, "result": {
                        "config": config, "status": status, "series": series, "frames": frames,
                    }}
                    return
                yield {"status": "running", "frame": frame, "series": list(series)}
                time.sleep(max(0, 1 / config["fps"] - (time.perf_counter() - started)))
