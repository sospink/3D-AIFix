"""Same supervisor for the backend station and the complete single-machine workspace."""
from __future__ import annotations

import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import time
import urllib.request
from contextlib import suppress

BACKEND = Path(__file__).resolve().parents[1]
JAR = BACKEND / "api/target/aifix-api-0.1.0-SNAPSHOT.jar"
HARNESS = BACKEND / "harness/.venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def service_env(env, service):
    """The UI and computation nodes must not inherit the API's credential file."""
    prefixes = {
        "worker": ("WORKER_", "AIFIX_PRESET_"),
        "harness": ("HARNESS_", "AIFIX_PRESET_MODE", "AIFIX_SETTINGS_DIR"),
        "web": (),
    }[service]
    system = {"PATH", "HOME", "USER", "SHELL", "LANG", "LC_ALL", "TMPDIR", "TEMP", "TMP",
              "SYSTEMROOT", "WINDIR", "PATHEXT", "APPDATA", "LOCALAPPDATA", "USERPROFILE",
              "COMSPEC", "PROGRAMFILES", "PNPM_HOME", "COREPACK_HOME", "SSL_CERT_FILE", "SSL_CERT_DIR"}
    clean = {key: value for key, value in env.items() if key.upper() in system or key.startswith(prefixes)}
    clean["AIFIX_ENV_FILE"] = os.devnull
    clean["PYTHONUTF8"] = "1"
    return clean


def check_harness():
    dsh = HARNESS.with_name("dsh.exe" if os.name == "nt" else "dsh")
    if not HARNESS.is_file() or not dsh.is_file() or not JAR.is_file():
        raise SystemExit("后端尚未构建。请在当前岗位执行 setup。")
    if os.name == "posix":
        with dsh.open("rb") as entry:
            line = entry.readline(1024)
            if line.startswith(b"#!/") and not Path(os.fsdecode(line[2:].strip())).is_file():
                raise SystemExit("Harness 入口指向旧目录，请移走 harness/.venv 再 setup。")


def stop(process):
    if process.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    else:
        with suppress(ProcessLookupError):
            os.killpg(process.pid, signal.SIGTERM)
    try:
        process.wait(timeout=12)
    except subprocess.TimeoutExpired:
        if os.name != "nt":
            with suppress(ProcessLookupError):
                os.killpg(process.pid, signal.SIGKILL)
        else:
            process.kill()
        process.wait()


def serve(home, env, *, full=False):
    check_harness()
    port = int(env.get("APP_PORT", "8080"))
    gateway = int(env.get("HARNESS_CONSOLE_PORT", "8091"))
    api = f"http://127.0.0.1:{port}"
    web_api = f"http://127.0.0.1:{gateway}"
    if len({port, gateway, 3000, int(env.get("HARNESS_NATIVE_PORT", "3081"))}) != 4:
        raise SystemExit("API、网页、网关、原生控制台端口必须互不相同。")
    ports = [port, gateway, int(env.get("HARNESS_NATIVE_PORT", "3081"))]
    if full:
        ports.append(3000)
    for value in ports:
        with socket.socket() as probe:
            if probe.connect_ex(("127.0.0.1", value)) == 0:
                raise SystemExit(f"端口 {value} 已在使用。请先关闭已有的本项目服务，未启动重复实例。")
    env = dict(env, HARNESS_API_URL=api, HARNESS_WEB_GATEWAY_URL=web_api)
    children = {}

    def launch(label, args, child_env, folder=home):
        print(f"启动 {label}", flush=True)
        children[label] = subprocess.Popen(args, cwd=folder, env=child_env,
                                           start_new_session=os.name == "posix")

    def alive():
        for label, child in children.items():
            if child.poll() is not None:
                raise SystemExit(f"{label} 意外退出，请检查该服务的启动输出。")

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def wait_for(url, condition):
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            alive()
            try:
                with opener.open(url, timeout=2) as response:
                    if condition(response.read(32768)):
                        return
            except (OSError, ValueError):
                pass
            time.sleep(.5)
        raise SystemExit(f"服务就绪检查超时：{url}")

    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        launch("Java API", ["java", "-jar", str(JAR)], env, BACKEND / "api")
        wait_for(api + "/api/v1/system/status",
                 lambda raw: json.loads(raw)["data"].get("presetMode") is True)
        for name, module in [("规划", "aifix_harness"), ("对话网关", "aifix_harness.console")]:
            launch(name, [str(HARNESS), "-m", module], service_env(env, "harness"))
        if full:
            launch("Worker", [str(home / "ai/worker/.venv/bin/python"), "-m", "aifix_worker"],
                   service_env(dict(env, WORKER_API_URL=api), "worker"))
            launch("Web", ["node", str(home / "product/run.mjs"), "start"],
                   dict(service_env(env, "web"), API_PROXY_TARGET=api, HARNESS_PROXY_TARGET=web_api))
            wait_for("http://127.0.0.1:3000/", lambda raw: b'id="root"' in raw)
        wait_for(web_api + "/_health", lambda raw: json.loads(raw).get("ready") is True)
        if full:
            wait_for(api + "/api/v1/system/status",
                     lambda raw: json.loads(raw)["data"].get("worker") == "UP")
        print("本机入口 http://127.0.0.1:3000/" if full else "后端已启动。等待产品、Worker 和采集端连接。", flush=True)
        while True:
            alive()
            time.sleep(.5)
    except KeyboardInterrupt:
        pass
    finally:
        for child in reversed(list(children.values())):
            stop(child)
