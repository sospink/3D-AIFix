from datetime import datetime, timezone
import logging
import platform
import threading
import httpx
from .client import WorkerApi
from .geometry.job import GeometryFailure, execute_task

log = logging.getLogger(__name__)


def system_probe(payload):
    """Real runtime inspection only; never pretend to produce a repaired model."""
    return {"kind": "SYSTEM_PROBE", "python": platform.python_version(),
            "platform": platform.system(), "receivedFieldCount": len(payload),
            "finishedAt": datetime.now(timezone.utc).isoformat()}


HANDLERS = {"SYSTEM_PROBE": system_probe}


def run_once(api: WorkerApi):
    api.seen()
    task = api.claim()
    if task is None:
        return False
    stop = threading.Event()
    lost = threading.Event()

    def renew():
        while not stop.wait(max(1, min(10, task["leaseSeconds"] / 3))):
            try:
                api.heartbeat(task)
            except httpx.HTTPError:
                lost.set()
                return

    renewer = threading.Thread(target=renew, daemon=True)
    renewer.start()
    try:
        handler = HANDLERS.get(task["type"])
        if task["type"] in ("ANALYZE_MODEL", "REPAIR_MODEL"):
            result = execute_task(api, task, lost)
            if not lost.is_set():
                api.complete(task, result)
                log.info("Geometry task completed: %s", task["id"])
        elif handler is None:
            api.fail(task, "UNSUPPORTED_TASK")
        else:
            result = handler(task["payload"])
            if not lost.is_set():
                api.complete(task, result)
                log.info("Task completed: %s", task["id"])
    except httpx.HTTPStatusError as error:
        if error.response.status_code != 409:
            raise
        log.warning("Discarded response for an expired/cancelled task: %s", task["id"])
    except GeometryFailure as error:
        if not lost.is_set():
            api.fail(task, str(error))
        log.warning("Geometry task refused: %s", task["id"])
    except Exception:
        if not lost.is_set():
            api.fail(task, "HANDLER_FAILED")
        log.error("Task handler failed: %s", task["id"])
    finally:
        stop.set()
        renewer.join(timeout=9)
    return True
