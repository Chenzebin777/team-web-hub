"""Serve the team hub and isolated, two-dimensional SCOPE demo on loopback."""

import argparse
import importlib
import json
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlsplit
from uuid import uuid4


ROOT = Path(__file__).resolve().parents[1]
RUNS_PATH = "/api/scope/runs"
RUN_PARAMETERS = {"seed", "obstacle_speed", "obstacles", "delta", "horizon", "fps"}
FRAME_METRICS = (
    "step", "width", "height", "jamming_radius", "cost_per_agent", "reward_sum",
    "strict_calls", "qp_failures", "global_collision_counter", "strict_step",
)
MAX_BODY_BYTES = 1024
MAX_RESULTS = 4


def replay_frame(frame):
    return {
        **{key: frame[key] for key in FRAME_METRICS},
        "hunters": [
            {key: agent[key] for key in ("pos", "radius", "sensor")}
            for agent in frame["hunters"]
        ],
        "targets": [
            {key: agent[key] for key in ("pos", "interference", "threshold")}
            for agent in frame["targets"]
        ],
        "obstacles": [
            {key: item[key] for key in ("pos", "radius", "vel")}
            for item in frame["obstacles"]
        ],
    }


def to_replay(result):
    return {
        "seed": result["config"]["seed"],
        "fps": result["config"]["fps"],
        "config": result["config"],
        "status": result["status"],
        "series": result["series"],
        "frames": [replay_frame(frame) for frame in result["frames"]],
    }


class SimulationRuns:
    def __init__(self, repo, checkpoint, scratch):
        sys.path.insert(0, str(repo))
        self.worker = importlib.import_module("repro.interactive_server")
        self.worker.UI = scratch
        self.active = None
        self.finished = {}
        Thread(
            target=self.worker.worker,
            args=(checkpoint, "SCOPE"),
            daemon=True,
        ).start()

    def ready(self):
        with self.worker.lock:
            return bool(self.worker.view.get("model_ready"))

    def start(self, params):
        if not isinstance(params, dict) or params.keys() - RUN_PARAMETERS - {"replace"}:
            raise ValueError("只接受页面列出的实验参数。")
        config = self.worker.validate({"seed": 14, **{key: params[key] for key in params if key != "replace"}})
        replace = params.get("replace")
        if replace is not None and not isinstance(replace, str):
            raise ValueError("回合编号无效。")
        with self.worker.lock:
            self.refresh()
            if self.active is not None and self.active != replace:
                return {"error": "已有一轮仿真正在运行，请稍后重试。"}, HTTPStatus.CONFLICT
            if not self.ready():
                return {"error": "仿真模型暂未就绪。"}, HTTPStatus.SERVICE_UNAVAILABLE
            self.worker.request_run(config)
            if self.active is not None:
                self.finish({"status": "stopped"})
            self.active = uuid4().hex
            return {"id": self.active}, HTTPStatus.ACCEPTED

    def refresh(self):
        if self.active is None:
            return
        state = self.worker.view
        if state["status"] in ("success", "timeout"):
            path = self.worker.UI / "runs" / state["result_file"]
            try:
                with path.open(encoding="utf-8") as file:
                    payload = {"status": "complete", "record": to_replay(json.load(file))}
            except (OSError, ValueError, KeyError, TypeError) as error:
                print(f"Could not read simulation result: {error}", file=sys.stderr)
                payload = {"status": "error", "error": "本轮结果读取失败，请重新运行。"}
            else:
                try:
                    path.unlink(missing_ok=True)
                except OSError as error:
                    print(f"Could not remove temporary result: {error}", file=sys.stderr)
        elif state["status"] == "error":
            payload = {"status": "error", "error": "本轮仿真失败，请重新运行。"}
        else:
            return
        self.finish(payload)

    def finish(self, payload):
        self.finished[self.active] = payload
        self.active = None
        if len(self.finished) > MAX_RESULTS:
            self.finished.pop(next(iter(self.finished)))

    def get(self, run_id):
        with self.worker.lock:
            self.refresh()
            if run_id in self.finished:
                return self.finished[run_id], HTTPStatus.OK
            if run_id != self.active:
                return {"error": "找不到这一轮仿真。"}, HTTPStatus.NOT_FOUND
            state = self.worker.view
            frame = state["frame"]
            return {
                "status": state["status"],
                "step": frame["step"] if frame else 0,
                "horizon": state["config"]["horizon"],
                "config": state["config"],
                "frame": replay_frame(frame) if frame else None,
                "series": state["series"],
            }, HTTPStatus.OK

    def control(self, run_id, action):
        with self.worker.lock:
            self.refresh()
            if self.active != run_id:
                return {"error": "该回合已经结束或不可用。"}, HTTPStatus.CONFLICT
            control = self.worker.control
            if action == "stop":
                control.update(generation=control["generation"] + 1, pending=None, paused=False)
                self.worker.view.update(status="stopped")
                self.finish({"status": "stopped"})
            else:
                control["paused"] = action == "pause"
                if self.worker.view["status"] in ("running", "paused"):
                    self.worker.view["status"] = "paused" if control["paused"] else "running"
            self.worker.lock.notify_all()
            return {"ok": True}, HTTPStatus.OK


class Handler(SimpleHTTPRequestHandler):
    def handle_one_request(self):
        self.connection.settimeout(15)
        super().handle_one_request()

    def send_json(self, payload, status=HTTPStatus.OK):
        body = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def send_head(self):
        directory = Path(self.directory).resolve()
        requested = Path(self.translate_path(self.path)).resolve()
        if not requested.is_relative_to(directory):
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        if requested.is_dir():
            index = requested / "index.html"
            if not index.is_file() or not index.resolve().is_relative_to(directory):
                self.send_error(HTTPStatus.NOT_FOUND)
                return None
        return super().send_head()

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/scope/health":
            self.send_json({"ready": self.server.runs.ready()})
        elif path.startswith(RUNS_PATH + "/"):
            self.send_json(*self.server.runs.get(path.rsplit("/", 1)[-1]))
        else:
            super().do_GET()

    def do_POST(self):
        path = urlsplit(self.path).path
        parts = path.removeprefix(RUNS_PATH + "/").split("/")
        control = path.startswith(RUNS_PATH + "/") and len(parts) == 2 and parts[1] in ("pause", "resume", "stop")
        if path != RUNS_PATH and not control:
            self.send_json({"error": "接口不存在。"}, HTTPStatus.NOT_FOUND)
            return
        if self.headers.get("Sec-Fetch-Site") not in (None, "same-origin"):
            self.send_json({"error": "请从仿真页面运行。"}, HTTPStatus.FORBIDDEN)
            return
        if self.headers.get_content_type() != "application/json":
            self.send_json({"error": "请求须使用 JSON。"}, HTTPStatus.UNSUPPORTED_MEDIA_TYPE)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= MAX_BODY_BYTES:
                self.send_json({"error": "请求大小超出范围。"}, HTTPStatus.BAD_REQUEST)
                return
            params = json.loads(self.rfile.read(length))
            if control:
                if params != {}:
                    raise ValueError("控制请求不接受参数。")
                payload = self.server.runs.control(*parts)
            else:
                payload = self.server.runs.start(params)
        except (ValueError, OverflowError, RecursionError):
            self.send_json({"error": "参数无效，请检查取值。"}, HTTPStatus.BAD_REQUEST)
            return
        self.send_json(*payload)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scope-repo", required=True, type=Path)
    parser.add_argument("--checkpoint", required=True, type=Path)
    parser.add_argument("--port", type=int, default=8792)
    args = parser.parse_args()
    repo, checkpoint = args.scope_repo.resolve(), args.checkpoint.resolve()
    if not (ROOT / "dist/index.html").is_file():
        parser.error("run node build.mjs first")
    if not (repo / "repro/interactive_server.py").is_file():
        parser.error("SCOPE directory must contain repro/interactive_server.py")
    if not (checkpoint / "DLinear.pt").is_file() or not (checkpoint / "UAV_Round_up").is_dir():
        parser.error("checkpoint must contain DLinear.pt and UAV_Round_up/")

    with TemporaryDirectory(prefix="scope-hub-") as scratch:
        handler = partial(Handler, directory=str(ROOT / "dist"))
        with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
            server.runs = SimulationRuns(repo, checkpoint, Path(scratch))
            print(f"Team hub: http://127.0.0.1:{server.server_port}/", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass


if __name__ == "__main__":
    main()
