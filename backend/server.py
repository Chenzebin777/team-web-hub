"""Serve the team hub and isolated, two-dimensional SCOPE demo."""

import argparse
import json
import os
from functools import partial
from http import HTTPStatus
from http.cookies import CookieError, SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import sys
from threading import Thread
from time import monotonic
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from scope_runtime import BOUNDS, ScopeRuntime, validate
from team_access import TeamAccess


ROOT = Path(__file__).resolve().parents[1]
CLOUD_TEAM_ACCESS = Path("/etc/secrets/scope-team-access.json")
SESSION_COOKIE = "__Host-scope-session"
RUNS_PATH = "/api/scope/runs"
RUN_PARAMETERS = {"seed", "obstacle_speed", "obstacles", "delta", "horizon", "fps"}
FRAME_METRICS = (
    "step", "width", "height", "jamming_radius", "cost_per_agent", "reward_sum",
    "strict_calls", "qp_failures", "global_collision_counter", "strict_step",
)
MAX_BODY_BYTES = 1024
MAX_RESULTS = 4
TEAM_PAUSE_SECONDS = 180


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
    def __init__(self, repo, checkpoint, team_mode=False):
        sys.path.insert(0, str(repo))
        self.worker = ScopeRuntime()
        self.active = None
        self.paused_at = None
        self.team_mode = team_mode
        self.finished = {}
        Thread(
            target=self.worker.serve,
            args=(checkpoint,),
            daemon=True,
        ).start()

    def ready(self):
        with self.worker.lock:
            return self.worker.ready

    def start(self, params, member):
        if not isinstance(params, dict) or params.keys() - RUN_PARAMETERS - {"replace"}:
            raise ValueError("只接受页面列出的实验参数。")
        config = validate({key: params[key] for key in params if key != "replace"})
        replace = params.get("replace")
        if replace is not None and not isinstance(replace, str):
            raise ValueError("回合编号无效。")
        with self.worker.lock:
            self.refresh()
            if self.active is not None and self.active != (member, replace):
                return {"error": "已有一轮仿真正在运行，请稍后重试。"}, HTTPStatus.CONFLICT
            if not self.ready():
                return {"error": "仿真模型暂未就绪。"}, HTTPStatus.SERVICE_UNAVAILABLE
            self.worker.request_run(config)
            if self.active is not None:
                self.finish({"status": "stopped"})
            run_id = uuid4().hex
            self.active = (member, run_id)
            return {"id": run_id}, HTTPStatus.ACCEPTED

    def refresh(self):
        if self.active is None:
            return
        state = self.worker.view
        if state["status"] in ("success", "timeout"):
            payload = {"status": "complete", "record": to_replay(state["result"])}
        elif state["status"] == "error":
            payload = {"status": "error", "error": "本轮仿真失败，请重新运行。"}
        elif self.team_mode and self.paused_at is not None and monotonic() - self.paused_at >= TEAM_PAUSE_SECONDS:
            self.worker.cancel()
            payload = {"status": "stopped"}
        else:
            return
        self.finish(payload)

    def finish(self, payload):
        self.finished[self.active] = payload
        self.active = None
        self.paused_at = None
        if len(self.finished) > MAX_RESULTS:
            self.finished.pop(next(iter(self.finished)))

    def get(self, run_id, member, after=-1):
        with self.worker.lock:
            self.refresh()
            key = (member, run_id)
            if key in self.finished:
                return self.finished[key], HTTPStatus.OK
            if key != self.active:
                return {"error": "找不到这一轮仿真。"}, HTTPStatus.NOT_FOUND
            state = self.worker.view
            frame = state["frame"]
            step = frame["step"] if frame else 0
            return {
                "status": state["status"],
                "step": step,
                "horizon": state["config"]["horizon"],
                "config": state["config"],
                "frame": replay_frame(frame) if frame and step > after else None,
                "series": state["series"][after + 1:],
            }, HTTPStatus.OK

    def control(self, run_id, action, member):
        with self.worker.lock:
            self.refresh()
            if self.active != (member, run_id):
                return {"error": "该回合已经结束或不可用。"}, HTTPStatus.CONFLICT
            if action == "stop":
                self.worker.cancel()
                self.finish({"status": "stopped"})
            else:
                self.worker.paused = action == "pause"
                self.paused_at = monotonic() if self.worker.paused else None
                if self.worker.view["status"] in ("running", "paused"):
                    self.worker.view["status"] = "paused" if self.worker.paused else "running"
                self.worker.lock.notify_all()
            return {"ok": True}, HTTPStatus.OK


class Handler(SimpleHTTPRequestHandler):
    def require_member(self):
        access = self.server.team_access
        if access is None and not self.server.cloud:
            return ""
        host = self.headers.get("Host", "").split(":")[0]
        if ((self.server.cloud or host not in ("127.0.0.1", "localhost")) and
                self.headers.get("X-Forwarded-Proto", "").rsplit(",", 1)[-1].strip().lower() != "https"):
            self.send_error(HTTPStatus.FORBIDDEN, "HTTPS required")
            return None
        if access is None:
            if urlsplit(self.path).path.startswith("/api/scope/"):
                return self.public_session()
            return ""
        member = access.identify(self.headers.get("Authorization", ""))
        if member is None:
            self.send_response(HTTPStatus.UNAUTHORIZED)
            self.send_header("WWW-Authenticate", 'Basic realm="Scope Team", charset="UTF-8"')
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", "0")
            self.end_headers()
        return member

    def public_session(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", "")).get(SESSION_COOKIE)
        except CookieError:
            cookie = None
        if cookie is not None and re.fullmatch(r"[a-f0-9]{32}", cookie.value):
            return cookie.value
        self.new_session = uuid4().hex
        return self.new_session

    def handle_one_request(self):
        self.connection.settimeout(15)
        self.new_session = None
        super().handle_one_request()

    def send_json(self, payload, status=HTTPStatus.OK):
        body = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if self.new_session is not None:
            self.send_header("Set-Cookie", f"{SESSION_COOKIE}={self.new_session}; Path=/; Secure; HttpOnly; SameSite=Strict")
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
        url = urlsplit(self.path)
        path = url.path
        if self.server.cloud and path == "/readyz":
            ready = self.server.runs.ready()
            self.send_json({"ready": ready}, HTTPStatus.OK if ready else HTTPStatus.SERVICE_UNAVAILABLE)
            return
        member = self.require_member()
        if member is None:
            return
        if path == "/api/scope/health":
            self.send_json({"ready": self.server.runs.ready(), "model": self.server.model_label})
        elif path.startswith(RUNS_PATH + "/"):
            try:
                after = int(parse_qs(url.query, keep_blank_values=True, max_num_fields=8).get("after", ["-1"])[0])
                if not -1 <= after <= BOUNDS["horizon"][1]:
                    raise ValueError
            except ValueError:
                self.send_json({"error": "仿真步数游标无效。"}, HTTPStatus.BAD_REQUEST)
                return
            self.send_json(*self.server.runs.get(path.rsplit("/", 1)[-1], member, after))
        else:
            super().do_GET()

    def do_HEAD(self):
        if self.require_member() is not None:
            super().do_HEAD()

    def do_POST(self):
        member = self.require_member()
        if member is None:
            return
        path = urlsplit(self.path).path
        parts = path.removeprefix(RUNS_PATH + "/").split("/")
        control = path.startswith(RUNS_PATH + "/") and len(parts) == 2 and parts[1] in ("pause", "resume", "stop")
        if path != RUNS_PATH and not control:
            self.send_json({"error": "接口不存在。"}, HTTPStatus.NOT_FOUND)
            return
        if (self.headers.get("Sec-Fetch-Site") not in (None, "same-origin") or
                ((self.server.cloud or self.server.team_access is not None) and
                 self.headers.get("X-Scope-Request") != "1")):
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
                payload = self.server.runs.control(*parts, member)
            else:
                payload = self.server.runs.start(params, member)
        except (ValueError, OverflowError, RecursionError):
            self.send_json({"error": "参数无效，请检查取值。"}, HTTPStatus.BAD_REQUEST)
            return
        self.send_json(*payload)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scope-repo", required=True, type=Path)
    parser.add_argument("--checkpoint", required=True, type=Path)
    parser.add_argument("--port", type=int)
    access_mode = parser.add_mutually_exclusive_group()
    access_mode.add_argument("--team-access", type=Path)
    access_mode.add_argument("--cloud", action="store_true", help="Serve behind an HTTPS reverse proxy")
    parser.add_argument("--model-label", default="本机模型检查点")
    args = parser.parse_args()
    repo, checkpoint = args.scope_repo.resolve(), args.checkpoint.resolve()
    if not (ROOT / "dist/index.html").is_file():
        parser.error("run node build.mjs first")
    if not (repo / "model/scope.py").is_file():
        parser.error("SCOPE directory must contain model/scope.py")
    if not (checkpoint / "DLinear.pt").is_file() or not (checkpoint / "UAV_Round_up").is_dir():
        parser.error("checkpoint must contain DLinear.pt and UAV_Round_up/")

    try:
        if args.cloud and os.environ.get("SCOPE_PUBLIC") != "1":
            secret = os.environ.get("SCOPE_TEAM_ACCESS")
            if secret:
                access = TeamAccess(json.loads(secret))
            else:
                access = TeamAccess.from_file(CLOUD_TEAM_ACCESS)
        else:
            access = TeamAccess.from_file(args.team_access) if args.team_access else None
        port = args.port if args.port is not None else int(os.environ.get("PORT", "7860") if args.cloud else "8792")
        if not 1 <= port <= 65535:
            raise ValueError("Port must be between 1 and 65535.")
    except (OSError, ValueError) as error:
        parser.error(str(error))
    address = "0.0.0.0" if args.cloud else "127.0.0.1"
    handler = partial(Handler, directory=str(ROOT / "dist"))
    with ThreadingHTTPServer((address, port), handler) as server:
        server.cloud = args.cloud
        server.team_access = access
        server.model_label = args.model_label
        server.runs = SimulationRuns(repo, checkpoint, team_mode=args.cloud or access is not None)
        print(f"Team hub listening on {address}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
