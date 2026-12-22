"""All three services on one Mac, Ubuntu machine, or Windows WSL2 installation."""
from __future__ import annotations

import argparse
import importlib.util
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "backend"))
from scripts import configure_local, dev, station  # noqa: E402


def role(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / name / "run.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    parser = argparse.ArgumentParser(description="RE:FORM 三目录单机模式")
    parser.add_argument("action", choices=["setup", "init", "material", "check", "start"])
    parser.add_argument("file", nargs="?", type=Path, help="复演包中的 assembly.glb")
    parser.add_argument("--minio-container")
    args = parser.parse_args()
    if os.name != "posix" or sys.version_info < (3, 10):
        raise SystemExit("单机版请在 Ubuntu、WSL2 或 macOS 里使用 Python 3.10+。")
    if args.action == "setup":
        subprocess.run(["node", "product/run.mjs", "setup"], cwd=ROOT, check=True)
        for folder in ("backend", "ai"):
            subprocess.run([sys.executable, "run.py", "setup"], cwd=ROOT / folder, check=True)
        return
    if args.action == "init":
        configure_local.main(ROOT, ["--minio-container", args.minio_container] if args.minio_container else [])
        return
    worker = role("ai")
    env = dev.environment()
    if args.action == "material":
        if not args.file:
            parser.error("material 需要指定工作网格路径")
        target = ROOT / env.get("AIFIX_PRESET_ASSEMBLY_PATH", ".local/presets/mesh1221/assembly.glb")
        worker.install_material(args.file.resolve(), target)
        return
    role("backend").validate(env)
    if not worker.check(station.service_env(env, "worker"), require_material=args.action == "check"):
        env["AIFIX_PRESET_ASSEMBLY_PATH"] = ""
    station.check_harness()
    if not (ROOT / "product/web/node_modules/vite").is_dir():
        raise SystemExit("缺少前端依赖，请执行 setup。")
    if args.action == "start":
        station.serve(ROOT, env, full=True)
    else:
        print("单机运行依赖已就绪，执行 start 即可。设备采集按需另开终端。")


if __name__ == "__main__":
    main()
