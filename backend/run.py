"""Backend station: only this directory is needed for the API and its local settings."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

from scripts import configure_local, dev, station

HOME_DIR = Path(__file__).resolve().parent
API = HOME_DIR / "api"


def validate(env):
    missing = [k for k in ("DB_USERNAME", "DB_PASSWORD", "APP_ADMIN_PASSWORD",
                            "WORKER_TOKEN", "HARNESS_TOKEN") if not env.get(k)]
    if missing:
        raise SystemExit("缺少本机配置：" + ", ".join(missing) + "。先运行 init，或填写 .env.local。")
    if min(len(env[k]) for k in ("WORKER_TOKEN", "HARNESS_TOKEN")) < 32 or \
            env["WORKER_TOKEN"] == env["HARNESS_TOKEN"]:
        raise SystemExit("两个独立服务令牌必须不同，且各自至少 32 个字符。")
    if env.get("AIFIX_PRESET_MODE", "").lower() != "true":
        raise SystemExit("比赛版要求 AIFIX_PRESET_MODE=true。")


def pair(env):
    private = HOME_DIR / ".local"
    private.mkdir(exist_ok=True, mode=0o700)
    dest = private / "worker.env.local"
    if dest.exists():
        raise SystemExit("已存在 .local/worker.env.local。如需重新配对，请先移走旧配对文件。")
    with os.fdopen(os.open(dest, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as f:
        f.write("WORKER_TOKEN=" + json.dumps(env["WORKER_TOKEN"]) + "\n")
    print("已生成 .local/worker.env.local。仅交给 AI 岗，在其 ai 目录运行 python3 run.py pair 文件路径。")


def main():
    parser = argparse.ArgumentParser(description="RE:FORM 后端岗位")
    parser.add_argument("action", choices=["init", "pair", "setup", "build", "test", "check", "start", "dev"])
    parser.add_argument("--minio-container")
    args = parser.parse_args()
    if args.action == "init":
        configure_local.main(HOME_DIR, ["--minio-container", args.minio_container] if args.minio_container else [])
        return
    wrapper = API / ("mvnw.cmd" if os.name == "nt" else "mvnw")
    if args.action == "setup":
        subprocess.run(["uv", "sync", "--project", "harness", "--python", "3.12", "--locked",
                        "--extra", "dev"], cwd=HOME_DIR, check=True)
    if args.action in ("setup", "build", "test"):
        cmd = ["test"] if args.action == "test" else ["-DskipTests", "package"]
        # Windows ZIP extractors can drop the POSIX executable bit before a WSL import.
        launcher = [str(wrapper)] if os.name == "nt" else ["sh", str(wrapper)]
        subprocess.run([*launcher, *cmd], cwd=API, check=True)
        return
    env = dev.environment(HOME_DIR)
    validate(env)
    if args.action == "pair":
        pair(env)
        return
    if args.action == "check":
        station.check_harness()
        print("后端配置完整。存储与链服务的实际连接状态请登录管理员系统设置核对。")
        return
    if args.action == "start":
        return station.serve(HOME_DIR, env)
    cmd = [str(wrapper), "-q", "spring-boot:run"]
    if os.name == "nt":
        sys.exit(subprocess.call(cmd, cwd=API, env=env))
    os.chdir(API)
    os.execvpe("sh", ["sh", *cmd], env)


if __name__ == "__main__":
    main()
