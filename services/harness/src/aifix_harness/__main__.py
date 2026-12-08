import argparse
import os
import time
from dotenv import load_dotenv
import httpx
from .managed_settings import load_model_settings

from .runner import HarnessApi, run_once


def main():
    parser = argparse.ArgumentParser(description="RE:FORM DeepSeek planning runner")
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    load_dotenv(os.environ.get("AIFIX_ENV_FILE", ".env.local"), override=False)
    load_model_settings()
    if os.environ.get("HARNESS_ENABLED", "true").lower() == "false":
        return

    route = os.environ.get("HARNESS_PROVIDER", "deepseek")
    if route not in ("deepseek", "proxy"):
        raise SystemExit("HARNESS_PROVIDER must be deepseek or proxy")
    required = ("HARNESS_TOKEN",) + (
        ("AI_PROXY_API_KEY", "AI_PROXY_BASE_URL", "AI_PROXY_MODEL") if route == "proxy"
        else ("DEEPSEEK_API_KEY", "DEEPSEEK_MODEL"))
    if any(not os.environ.get(name) for name in required):
        raise SystemExit("Configure the selected Harness provider and HARNESS_TOKEN privately")
    if len(os.environ["HARNESS_TOKEN"]) < 32:
        raise SystemExit("HARNESS_TOKEN must contain at least 32 characters")
    api = HarnessApi(os.environ.get("HARNESS_API_URL", "http://127.0.0.1:8080"),
                     os.environ["HARNESS_TOKEN"], os.environ.get("HARNESS_ID", "local-planner-01"))
    try:
        while True:
            try:
                worked = run_once(api, max(10, min(300, int(
                    os.environ.get("HARNESS_TIMEOUT_SECONDS", "120")))))
                if args.once:
                    print("planning_task_processed" if worked else "no_tasks")
                    return
            except httpx.HTTPError:
                if args.once:
                    raise SystemExit("Harness gateway unavailable") from None
            time.sleep(2)
    except KeyboardInterrupt:
        pass
    finally:
        api.http.close()


if __name__ == "__main__":
    main()
