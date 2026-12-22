"""Standalone CPU Worker. Only the Worker token is delegated to this station."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
from urllib.parse import urlsplit

BASE = Path(__file__).resolve().parent
PYTHON = BASE / "worker/.venv/bin/python"
MATERIAL = BASE / ".local/presets/mesh1221/assembly.glb"


def setup():
    subprocess.run(["uv", "sync", "--project", "worker", "--python", "3.12", "--locked",
                    "--extra", "dev", "--extra", "radial", "--extra", "infill"], check=True)
    build = BASE / ".local/pmp"
    subprocess.run(["cmake", "-S", "worker/native/pmp", "-B", str(build),
                    "-DCMAKE_BUILD_TYPE=Release", f"-DCMAKE_INSTALL_PREFIX={BASE / 'worker/.venv'}"], check=True)
    subprocess.run(["cmake", "--build", str(build), "--parallel", "2"], check=True)
    subprocess.run(["cmake", "--install", str(build)], check=True)
    subprocess.run(["sh", "scripts/build-meshoptimizer.sh"], check=True,
                   env=dict(os.environ, WORKER_PYTHON=str(PYTHON)))


def credentials(values):
    if len(values.get("WORKER_TOKEN", "")) < 32:
        raise SystemExit("请向后端岗领取 Worker 配对文件，再运行 pair。")


def load_settings(file):
    values = {}
    for line in file.read_text(encoding="utf-8-sig").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        name, sep, raw = line.partition("=")
        raw = raw.strip()
        if not sep:
            raise SystemExit("配置格式应为 KEY=value。")
        value = json.loads(raw) if raw.startswith('"') else raw.strip("'")
        if not isinstance(value, str) or any(c in value for c in "\r\n\0"):
            raise SystemExit("配置值必须为单行文本。")
        values[name.strip()] = value
    return values


def pair(path):
    values = load_settings(path)
    if set(values) != {"WORKER_TOKEN"}:
        raise SystemExit("仅接受后端岗生成的 worker.env.local，不能复制后端配置。")
    credentials(values)
    dest = BASE / ".env.local"
    if dest.exists():
        raise SystemExit("已有 .env.local，未覆盖。如需重新配对请先移走旧文件。")
    config = load_settings(BASE / ".env.example") | values
    with os.fdopen(os.open(dest, os.O_WRONLY | os.O_EXCL | os.O_CREAT, 0o600), "w", encoding="utf-8") as f:
        for key, value in config.items():
            f.write(f"{key}={json.dumps(value)}\n")
    print("AI 岗配对文件已就绪。")


def verify_material(file):
    sys.path.insert(0, str(BASE / "worker/src"))
    from aifix_worker.geometry.preset_assembly import MESH_1221, ASSEMBLY_LIMIT
    if not file.is_file() or file.stat().st_size > ASSEMBLY_LIMIT:
        raise SystemExit("请运行 material 命令导入复演包的 运行素材/assembly.glb。")
    if hashlib.sha256(file.read_bytes()).hexdigest() != MESH_1221["assemblySha256"]:
        raise SystemExit("试拼网格与登记摘要不符，请使用原始 assembly.glb。")


def settings():
    template = load_settings(BASE / ".env.example")
    private = BASE / ".env.local"
    saved = load_settings(private) if private.is_file() else {}
    if set(saved) - set(template):
        raise SystemExit("AI 岗只接受本目录 .env.example 中列出的字段。")
    env = {key: os.environ.get(key, saved.get(key, default)) for key, default in template.items()}
    credentials(env)
    if env["AIFIX_PRESET_MODE"].lower() != "true":
        raise SystemExit("分机比赛模式必须启用本地预置。")
    url = urlsplit(env["WORKER_API_URL"])
    if (url.scheme not in ("https", "http") or not url.hostname
            or (url.scheme == "http" and url.hostname not in ("127.0.0.1", "localhost", "::1"))
            or url.username is not None
            or url.query or url.fragment or url.path not in ("", "/") or url.port == 0):
        raise SystemExit("请填写本机转发的回环地址或后端 HTTPS 地址。")
    env["AIFIX_ENV_FILE"] = os.devnull
    return env


def check(env, *, require_material=True):
    for path in [PYTHON, PYTHON.with_name("aifix-pmp-fill"), PYTHON.with_name("gltfpack")]:
        if not path.is_file() or not os.access(path, os.X_OK):
            raise SystemExit(f"运行环境不完整：{path.name}，请先执行 setup。")
    subprocess.run([str(PYTHON), "-c", "import aifix_worker, scipy, triangle"], check=True)
    material = BASE / env["AIFIX_PRESET_ASSEMBLY_PATH"]
    if not require_material and not material.exists():
        print("未导入 assembly.glb：可以处理普通任务；Mesh 1221 复演前请运行 material、check 并重启。", flush=True)
        return False
    verify_material(material)
    print("本地环境和试拼网格校验通过。节点注册情况请在平台查看。", flush=True)
    return True


def install_material(source, destination=MATERIAL):
    verify_material(source)
    if destination.exists():
        verify_material(destination)
    else:
        destination.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with source.open("rb") as src, destination.open("xb") as dst:
            shutil.copyfileobj(src, dst)
        verify_material(destination)
    print("Mesh 1221 参考网格已准备好。")


def main():
    parser = argparse.ArgumentParser(description="AI 岗 · 单个几何与动画 Worker")
    parser.add_argument("action", choices=["setup", "pair", "material", "check", "start", "connect", "test"])
    parser.add_argument("target", nargs="?")
    parser.add_argument("port", nargs="?", type=int, default=22)
    args = parser.parse_args()
    if args.action == "connect":
        if not re.fullmatch(r"[\w][\w.-]*@[A-Za-z0-9][A-Za-z0-9.-]*", args.target or "") or not 1 <= args.port <= 65535:
            parser.error("connect 后端系统用户@后端地址 [SSH端口]")
        print("维持此终端：转入后端和网页；Ctrl+C 断开。", flush=True)
        os.execvp("ssh", ["ssh", "-NT", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=20",
                          "-p", str(args.port), "-L", "127.0.0.1:8080:127.0.0.1:8080",
                          "-L", "127.0.0.1:3000:127.0.0.1:3000",
                          args.target])
    source = Path(args.target).resolve() if args.target else None
    os.chdir(BASE)
    if os.name != "posix" or sys.version_info < (3,10):
        raise SystemExit("请在 Ubuntu、WSL2 或 macOS 中使用 Python 3.10+ 启动，uv 自动准备 Python 3.12。")
    if args.action == "setup":
        return setup()
    if args.action == "test":
        sys.exit(subprocess.call([str(PYTHON), "-m", "pytest"], cwd=BASE / "worker"))
    if args.action in ("pair", "material") and not source:
        parser.error("请提供输入文件路径。")
    if args.action == "pair":
        return pair(source)
    if args.action == "material":
        return install_material(source)
    config = settings()
    check(config, require_material=args.action == "check")
    if args.action == "check":
        return
    safe = {k: v for k, v in os.environ.items()
            if k in ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "SSL_CERT_FILE", "SSL_CERT_DIR")}
    os.execve(str(PYTHON), [str(PYTHON), "-m", "aifix_worker"], safe | config)


if __name__ == "__main__":
    main()
