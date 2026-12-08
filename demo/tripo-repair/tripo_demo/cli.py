import argparse
from pathlib import Path
import json
import sys
import uuid

import httpx

from .client import TripoClient
from .config import Config, DemoError, read_json
from .workflow import prepare, start, wait


def main():
    parser = argparse.ArgumentParser(description="独立百炼Tripo验证；每个阶段最多提交一次，不触碰正式数据库")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("probe", help="只读查询随机任务ID；不创建收费任务")
    prepared = commands.add_parser("prepare")
    prepared.add_argument("--case", choices=["lid", "holder", "paperweight", "complex-vase"], default="complex-vase")
    submitted = commands.add_parser("submit")
    submitted.add_argument("--run", required=True, type=Path)
    submitted.add_argument("--stage", required=True, choices=["segment", "completion"])
    submitted.add_argument("--parts", nargs="+")
    submitted.add_argument("--mode", choices=["ai_completion", "quick_cap"], default="ai_completion")
    submitted.add_argument("--retry-rejected", action="store_true",
                           help="仅允许修正明确4xx拒绝且无任务ID的请求；不允许重试未知提交")
    submitted.add_argument("--retry-terminal", action="store_true",
                           help="显式重试已查询确认FAILED的任务，保留旧任务；可能产生新费用")
    polled = commands.add_parser("wait")
    polled.add_argument("--run", required=True, type=Path)
    polled.add_argument("--stage", required=True, choices=["segment", "completion"])
    polled.add_argument("--timeout", type=int, default=900)
    evaluated = commands.add_parser("evaluate")
    evaluated.add_argument("--run", required=True, type=Path)
    served = commands.add_parser("serve")
    served.add_argument("--run", required=True, type=Path)
    served.add_argument("--port", type=int, default=5206)
    shown = commands.add_parser("status")
    shown.add_argument("--run", required=True, type=Path)
    published = commands.add_parser("host-input")
    published.add_argument("--run", required=True, type=Path)
    published.add_argument("--port", type=int, default=5207)
    args = parser.parse_args()
    client = None
    try:
        if args.command == "prepare":
            print(json.dumps({"run": str(prepare(args.case)), "synthetic": True}, ensure_ascii=False))
            return
        if args.command == "status":
            print(json.dumps(read_json(args.run / "report.json"), ensure_ascii=False, indent=2))
            return
        if args.command == "host-input":
            from .fixture_host import serve_input
            serve_input(args.run, args.port)
            return
        if args.command == "evaluate":
            from .evaluate import evaluate
            result = evaluate(args.run)
        elif args.command == "serve":
            from .viewer import serve
            serve(args.run, args.port)
            return
        else:
            client = TripoClient(Config.load())
            if args.command == "probe":
                response = client.task(str(uuid.uuid4()))
                result = {"httpReachable": True, "taskStatus": response.get("output", {}).get("task_status"),
                          "requestId": response.get("request_id"),
                          "note": "只读路由可达不等于Tripo模型授权或修复已经验证"}
            elif args.command == "submit":
                result = start(args.run, client, args.stage, args.parts, args.mode,
                               args.retry_rejected, args.retry_terminal)
            else:
                result = wait(args.run, client, args.stage, args.timeout)
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except (DemoError, httpx.HTTPError, OSError, ValueError) as error:
        message = client.config.safe_message(error) if client else str(error)
        print(json.dumps({"error": message, "automaticallyResubmitted": False}, ensure_ascii=False),
              file=sys.stderr)
        raise SystemExit(1) from None
    finally:
        if client:
            client.close()
