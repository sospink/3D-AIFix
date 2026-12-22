"""Foreground-only directory ingest command. No installation of background agents."""
from __future__ import annotations

import argparse
import getpass
import json
import os
from pathlib import Path
import sqlite3
import sys
import time
import warnings

from .client import Api, endpoint
from .errors import CaptureError, ConfigurationError
from .files import root_directory, stable_files
from .state import State
from .sync import Sync


def emit(value: dict) -> None:
    print(json.dumps(value, ensure_ascii=False), flush=True)


def parser() -> argparse.ArgumentParser:
    value = argparse.ArgumentParser(description="RE:FORM 原厂导出目录同步（不控制扫描仪）")
    mode = value.add_mutually_exclusive_group(required=True)
    mode.add_argument("--once", action="store_true", help="稳定检查并同步一轮后退出")
    mode.add_argument("--watch", action="store_true", help="在当前终端持续检查，Ctrl+C暂停")
    mode.add_argument("--dry-run", action="store_true", help="只读扫描，不认证、不上传、不写状态")
    mode.add_argument("--status", action="store_true", help="仅显示当前账号/项目/目录的本机记录")
    value.add_argument("--directory", required=True, type=Path, help="原厂软件导出的目录")
    value.add_argument("--endpoint", default="http://127.0.0.1:8080/api/v1")
    value.add_argument("--project", help="已授权项目ID")
    value.add_argument("--username", default=os.environ.get("AIFIX_CAPTURE_USERNAME", ""))
    value.add_argument("--units", choices=("mm", "cm", "m"), default="mm")
    value.add_argument("--up-axis", choices=("Y", "Z"), default="Y")
    value.add_argument("--recursive", action="store_true", help="检查子目录，仍拒绝符号链接")
    value.add_argument("--stable-seconds", type=float, default=2)
    value.add_argument("--interval", type=float, default=10, help="watch两轮之间的秒数，至少2秒")
    value.add_argument("--state-dir", type=Path, default=Path.home() / ".local/state/reform-capture")
    value.add_argument("--new-session", action="store_true",
                       help="原会话已取消/过期时显式申请新会话；不改变已完成资产")
    return value


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    api = None
    completed_cleanly = False
    try:
        if os.name not in ("posix", "nt"):
            raise ConfigurationError("请在 Windows、macOS 或 Linux 上运行。")
        if not 0.1 <= args.stable_seconds <= 3600 or not 2 <= args.interval <= 3600:
            raise ConfigurationError("稳定等待需0.1至3600秒，轮询间隔需2至3600秒。")
        root = root_directory(args.directory)
        base = endpoint(args.endpoint)
        if args.dry_run:
            files, waiting, rejected = stable_files(root, seconds=args.stable_seconds,
                                                   recursive=args.recursive)
            for file in files:
                emit({"event": "STABLE_FILE", "path": file.relative, "sizeBytes": file.size,
                      "sha256": file.sha256})
            for relative in waiting:
                emit({"event": "WAITING_FOR_EXPORT", "path": relative})
            for relative, message in rejected:
                emit({"event": "FILE_REJECTED", "path": relative, "message": message})
            emit({"event": "DRY_RUN_COMPLETE", "stable": len(files), "waiting": len(waiting),
                  "rejected": len(rejected),
                  "note": "只读检查，未连接平台，未写入本机状态"})
            return 0
        if not args.project or not args.username.strip():
            raise ConfigurationError("同步或状态查询需要--project和--username。")
        if args.status:
            with State(args.state_dir) as state:
                namespace = State.namespace(base, args.username.strip(), args.project, root)
                for row in state.list(namespace):
                    emit({"event": "LOCAL_STATE", **row})
            return 0
        password = os.environ.get("AIFIX_CAPTURE_PASSWORD")
        if password is None:
            if not sys.stdin.isatty():
                raise ConfigurationError("当前终端不支持掩码输入，请在本机交互终端运行。")
            with warnings.catch_warnings():
                warnings.simplefilter("error", getpass.GetPassWarning)
                try:
                    password = getpass.getpass("团队账号密码（仅本次进程使用）：")
                except (getpass.GetPassWarning, EOFError) as error:
                    raise ConfigurationError("当前终端无法安全读取密码，未回退为明文输入。") from error
        api = Api(base)
        username = api.login(args.username, password)
        del password
        with State(args.state_dir) as state:
            runner = Sync(api, state, root, args.project, units=args.units, up_axis=args.up_axis,
                          recursive=args.recursive, stable_seconds=args.stable_seconds, emit=emit,
                          new_session=args.new_session)
            emit({"event": "SIGNED_IN", "username": username,
                  "note": "前台运行，不控制扫描仪，不自动修复"})
            while True:
                counts = runner.run_once()
                if not args.watch:
                    completed_cleanly = True
                    return 3 if counts["waiting"] or counts["rejected"] else 0
                time.sleep(args.interval)
    except KeyboardInterrupt:
        emit({"event": "PAUSED", "note": "上传会话保留，下次运行核对原文件后续传"})
        return 130
    except CaptureError as error:
        emit({"event": "STOPPED", "code": error.code, "message": str(error)})
        return 2
    except (OSError, ValueError, sqlite3.Error):
        emit({"event": "STOPPED", "code": "LOCAL_IO", "message": "本机文件或状态不可用，请检查目录权限。"})
        return 2
    finally:
        if api is not None:
            # In particular, never make an extra CSRF/logout attempt after
            # 401/403/429 or an interrupted command.
            if completed_cleanly:
                api.logout()
            api.close()


if __name__ == "__main__":
    sys.exit(main())
