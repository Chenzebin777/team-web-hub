"""Build and run the team website with the SCOPE simulator."""

import argparse
from base64 import b64decode, b64encode
import csv
import hashlib
from importlib.util import find_spec
import json
import os
from pathlib import Path
from queue import Empty, Queue
import re
from secrets import token_urlsafe
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, ProxyHandler, build_opener, getproxies
import venv

from backend.team_access import passphrase_digest


ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / ".runtime"
UPSTREAM = "https://github.com/98177qdn/SCOPE.git"
SCOPE_REVISION = "959de3bf5e2ccaaecdd749a0ae0059ddb27536e1"
PYTHON_IMPORTS = ("torch", "numpy", "cvxpy", "ecos", "gymnasium", "matplotlib")
TUNNEL_HOST = "localhost.run"
TUNNEL_FINGERPRINT = "pG6qrBxubYfWa1Zadu/V0NUgjEDiBds/7e2xzte/QNM"
QUICK_URL = re.compile(r"https://[a-z0-9-]+(?:\.app)?\.(?:lhr\.life|lhr\.rocks)(?=[:/\s,]|$)")


def network_environment():
    env = os.environ.copy()
    for scheme, proxy in getproxies().items():
        if scheme in ("http", "https"):
            env.setdefault(scheme.upper() + "_PROXY", proxy)
    return env


def prepare_scope():
    destination = RUNTIME / "scope"
    if not destination.exists():
        print("正在下载论文的固定版本和预训练检查点…", flush=True)
        with TemporaryDirectory(dir=RUNTIME, prefix="scope-setup-") as temporary:
            checkout = Path(temporary) / "source"
            env = network_environment()
            subprocess.run(["git", "init", "--quiet", str(checkout)], check=True)
            subprocess.run(["git", "-C", str(checkout), "fetch", "--depth=1", UPSTREAM, SCOPE_REVISION],
                           check=True, env=env)
            subprocess.run(["git", "-C", str(checkout), "checkout", "--quiet", "--detach", "FETCH_HEAD"], check=True)
            checkout.rename(destination)
    revision = subprocess.check_output(["git", "-C", str(destination), "rev-parse", "HEAD"], text=True).strip()
    if revision != SCOPE_REVISION:
        raise RuntimeError("运行目录中的 SCOPE 版本与仓库固定版本不同。")
    return destination


def prepare_python():
    if all(find_spec(module) is not None for module in PYTHON_IMPORTS):
        return Path(sys.executable)
    if not (3, 9) <= sys.version_info[:2] <= (3, 12):
        raise RuntimeError("首次安装请用 Python 3.9 至 3.12（推荐 3.12）运行 start.py。")
    folder = RUNTIME / "venv"
    interpreter = folder / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if not interpreter.is_file():
        venv.EnvBuilder(with_pip=True).create(folder)
    check = "import " + ", ".join(PYTHON_IMPORTS)
    if subprocess.run([str(interpreter), "-c", check], capture_output=True).returncode:
        print("正在安装 CPU 仿真依赖…", flush=True)
        env = network_environment()
        pip = [str(interpreter), "-m", "pip", "install", "--disable-pip-version-check"]
        subprocess.run(pip + ["torch==2.7.1", "--index-url", "https://download.pytorch.org/whl/cpu"],
                       env=env, check=True)
        subprocess.run(pip + ["-r", str(ROOT / "backend" / "requirements.txt")], env=env, check=True)
    return interpreter


def tunnel_command(port):
    scan = subprocess.run(
        ["ssh-keyscan", "-T", "8", "-t", "ed25519", TUNNEL_HOST],
        capture_output=True, text=True, check=True, timeout=12,
    )
    host_file = RUNTIME / "tunnel-hosts"
    for line in scan.stdout.splitlines():
        parts = line.split()
        if len(parts) == 3 and parts[:2] == [TUNNEL_HOST, "ssh-ed25519"]:
            digest = hashlib.sha256(b64decode(parts[2], validate=True)).digest()
            if b64encode(digest).decode("ascii").rstrip("=") == TUNNEL_FINGERPRINT:
                host_file.write_text(line + "\n", encoding="ascii")
                break
    else:
        raise RuntimeError("HTTPS 转发服务的 SSH 主机指纹不匹配。")
    return [
        "ssh", "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
        "-o", "UserKnownHostsFile=.runtime/tunnel-hosts", "-o", "GlobalKnownHostsFile=none",
        "-o", "HostKeyAlgorithms=ssh-ed25519", "-o", "PreferredAuthentications=none",
        "-o", "IdentityFile=none", "-o", "IdentityAgent=none", "-o", "ConnectTimeout=12",
        "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30",
        "-R", f"80:127.0.0.1:{port}", f"nokey@{TUNNEL_HOST}",
        "--", "--inject-http-proxy-headers",
    ]


def team_access(members):
    if any(not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}", entry) for entry in members):
        raise ValueError("团队用户名只能使用 GitHub 用户名格式。")
    if len({entry.lower() for entry in members}) != len(members):
        raise ValueError("团队名单包含重复的用户名。")
    home = Path(os.environ.get("LOCALAPPDATA", Path.home()))
    folder = home / "ScopeTeamHub"
    folder.mkdir(exist_ok=True, mode=0o700)
    csv_path = folder / "team-logins.csv"
    access_path = folder / "team-access.json"
    existing = {}
    if csv_path.is_file():
        with csv_path.open(encoding="utf-8-sig", newline="") as file:
            existing = {row["username"].lower(): row["passphrase"] for row in csv.DictReader(file)}
    entries = {}
    for username in members:
        entries[username] = existing.get(username.lower()) or token_urlsafe(24)
    with csv_path.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(["username", "passphrase"])
        writer.writerows(entries.items())
    access_path.write_text(json.dumps({user: passphrase_digest(secret) for user, secret in entries.items()}),
                           encoding="utf-8")
    if os.name != "nt":
        csv_path.chmod(0o600)
        access_path.chmod(0o600)
    first = next(iter(entries.items()))
    authorization = "Basic " + b64encode(":".join(first).encode("utf-8")).decode("ascii")
    return access_path, csv_path, authorization


def wait_for_backend(process, local_url, authorization):
    opener = build_opener(ProxyHandler({}))
    headers = {"Authorization": authorization} if authorization else {}
    request = Request(local_url + "api/scope/health", headers=headers)
    deadline = monotonic() + 45
    while monotonic() < deadline and process.poll() is None:
        try:
            with opener.open(request, timeout=3) as response:
                if json.load(response)["ready"]:
                    return
        except (URLError, TimeoutError):
            pass
        sleep(.4)
    raise RuntimeError("Python 仿真服务未能就绪，请查看终端输出。")


def log_tunnel(pipe, urls):
    for line in pipe:
        match = QUICK_URL.search(line)
        if match:
            urls.put(match.group())
        elif line.startswith(("ssh:", "Warning:", "Permission denied", "Error:")):
            print(line.rstrip(), flush=True)
    urls.put(None)


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def verify_shared(process, url, authorization):
    opener = build_opener(NoRedirects())
    health_url = url + "/api/scope/health"
    deadline = monotonic() + 45
    while monotonic() < deadline and process.poll() is None:
        try:
            with opener.open(health_url, timeout=5):
                raise RuntimeError("共享地址允许匿名访问，已停止共享。")
        except HTTPError as error:
            if error.code == 401 and 'realm="Scope Team"' in error.headers.get("WWW-Authenticate", ""):
                break
        except (URLError, TimeoutError):
            pass
        sleep(1)
    else:
        raise RuntimeError("共享转发未连通，已关闭临时共享。")
    request = Request(health_url, headers={"Authorization": authorization})
    with opener.open(request, timeout=12) as response:
        if not json.load(response)["ready"]:
            raise RuntimeError("共享地址已连接，但模型服务尚未就绪。")


def stop_process(process):
    if process is not None and process.poll() is None:
        process.terminate()
        try:
            process.wait(5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scope-repo", type=Path, help="Use a trusted existing SCOPE checkout")
    parser.add_argument("--checkpoint", type=Path, help="Use a trusted local checkpoint directory")
    parser.add_argument("--port", type=int, help="Defaults to 8792 locally and 8793 in shared mode")
    parser.add_argument("--share", action="store_true", help="Start a team-only HTTPS demo")
    parser.add_argument("--members", nargs="+", help="Usernames authorized for the shared demo")
    args = parser.parse_args()
    if args.share and not args.members:
        parser.error("--share requires --members")
    port = args.port if args.port is not None else (8793 if args.share else 8792)
    if not 1 <= port <= 65535:
        parser.error("--port must be between 1 and 65535")
    RUNTIME.mkdir(exist_ok=True)
    scope_repo = args.scope_repo.resolve() if args.scope_repo else prepare_scope()
    checkpoint = args.checkpoint.resolve() if args.checkpoint else scope_repo / "tmp" / "scope"
    python = prepare_python()
    subprocess.run(["node", "build.mjs"], cwd=ROOT, check=True)
    prefix = [str(python), "-u", "-B", str(ROOT / "backend" / "server.py")]
    label = "自备模型检查点" if args.checkpoint else "作者预训练检查点"
    command = prefix + ["--scope-repo", str(scope_repo), "--checkpoint", str(checkpoint),
                        "--port", str(port), "--model-label", label]
    authorization = None
    if args.share:
        forward = tunnel_command(port)
        members, logins, authorization = team_access(args.members)
        command.extend(("--team-access", str(members)))
    server = tunnel = None
    try:
        server = subprocess.Popen(command, cwd=ROOT)
        local_url = f"http://127.0.0.1:{port}/"
        wait_for_backend(server, local_url, authorization)
        if args.share:
            urls = Queue()
            tunnel = subprocess.Popen(
                forward, cwd=ROOT,
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding="utf-8", errors="replace",
            )
            Thread(target=log_tunnel, args=(tunnel.stdout, urls), daemon=True).start()
            try:
                url = urls.get(timeout=45)
            except Empty as error:
                raise RuntimeError("未获取到共享地址，查看前面的 SSH 输出。") from error
            if url is None:
                raise RuntimeError("HTTPS 转发已退出，查看前面的 SSH 输出。")
            verify_shared(tunnel, url, authorization)
            print(f"团队 HTTPS 地址: {url}", flush=True)
            print(f"本机账号文件: {logins}", flush=True)
            while tunnel.poll() is None and server.poll() is None:
                sleep(1)
            raise RuntimeError("共享服务已退出。")
        else:
            print(f"本地演示已就绪: {local_url}", flush=True)
            server.wait()
    except KeyboardInterrupt:
        pass
    finally:
        stop_process(tunnel)
        stop_process(server)


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError, subprocess.SubprocessError) as error:
        sys.exit(str(error))
