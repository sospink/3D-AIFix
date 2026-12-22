import argparse
import os
import time
from dotenv import load_dotenv
import httpx
from .managed_settings import MODEL_FIELDS, load_model_settings, preset_mode

from .runner import HarnessApi, run_once


def main():
    parser = argparse.ArgumentParser(description="RE:FORM DeepSeek planning runner")
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    load_dotenv(os.environ.get("AIFIX_ENV_FILE", ".env.local"), override=False)
    load_model_settings()
    if os.environ.get("HARNESS_ENABLED", "true").lower() == "false":
        return

    required = ("HARNESS_TOKEN",) if preset_mode() else ("HARNESS_TOKEN", *MODEL_FIELDS)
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
