import argparse
import logging
import time
import httpx
from .client import WorkerApi
from .config import Settings
from .runner import run_once
from .exhibit_stage import merge_once


def main():
    parser = argparse.ArgumentParser(description="RE:FORM leased CPU geometry worker")
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    settings = Settings.from_env()
    api = WorkerApi(settings)
    try:
        while True:
            try:
                worked = run_once(api) or merge_once(api)
                if args.once:
                    print("task_processed" if worked else "no_tasks")
                    return
            except httpx.HTTPError as error:
                logging.error("API unavailable: %s", type(error).__name__)
                if args.once:
                    raise SystemExit(1) from None
            time.sleep(settings.poll_seconds)
    except KeyboardInterrupt:
        pass
    finally:
        api.close()


if __name__ == "__main__":
    main()
