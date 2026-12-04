import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time
import httpx
from .contracts import PlanInput, parse_draft


def child_environment(task_home: str) -> dict[str, str]:
    """SDK child receives no business token, DB or S3 credential."""
    result = {name: os.environ[name] for name in (
        "PATH", "LANG", "LC_ALL", "TMPDIR", "SYSTEMROOT",
        "DEEPSEEK_API_KEY", "DEEPSEEK_BASE_URL", "DEEPSEEK_MODEL",
    ) if name in os.environ}
    result.update(HOME=task_home, AIFIX_TASK_HOME=task_home, NO_PROXY="*")
    return result


class HarnessApi:
    def __init__(self, url: str, token: str, runner_id: str, transport=None):
        self.runner_id = runner_id
        self.http = httpx.Client(
            base_url=url, headers={"Authorization": f"Bearer {token}"},
            timeout=8, trust_env=False, transport=transport,
        )

    def post(self, suffix, body):
        response = self.http.post("/internal/harness/" + suffix, json=body)
        response.raise_for_status()
        return None if response.status_code == 204 else response.json()["data"]

    def claim(self):
        return self.post("tasks/claim", {
            "workerId": self.runner_id, "capabilities": ["AGENT_PLAN"],
        })

    def lease(self, task, action, **extra):
        return self.post(f"tasks/{task['id']}/{action}",
                         {"leaseToken": task["leaseToken"], **extra})


def execute_bounded(payload: dict, cancelled: threading.Event, seconds: int) -> dict:
    PlanInput.model_validate(payload)
    with tempfile.TemporaryDirectory(prefix="aifix-plan-") as home:
        # All SDK descendants inherit this process group. The owner kills it on cancellation/timeout.
        with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
            process = subprocess.Popen(
                [sys.executable, "-m", "aifix_harness.execute"],
                stdin=subprocess.PIPE, stdout=stdout, stderr=stderr,
                env=child_environment(home), cwd=home, start_new_session=True,
            )
            try:
                process.stdin.write(json.dumps(payload, ensure_ascii=False).encode())
                process.stdin.close()
                deadline = time.monotonic() + seconds
                while process.poll() is None:
                    if cancelled.wait(.2) or time.monotonic() >= deadline:
                        raise TimeoutError("HARNESS_CANCELLED_OR_TIMED_OUT")
                    if stdout.tell() > 65536 or stderr.tell() > 1048576:
                        raise ValueError("HARNESS_OUTPUT_TOO_LARGE")
                stdout.seek(0)
                raw = stdout.read(65537)
                if process.returncode or len(raw) > 65536:
                    stderr.seek(0)
                    diagnostic = re.search(rb"HARNESS_EXECUTION_FAILED:([A-Za-z]+)",
                                           stderr.read(1048576))
                    category = diagnostic[1].decode() if diagnostic else "RuntimeFailure"
                    raise ValueError("HARNESS_EXECUTION_FAILED:" + category)
                result = json.loads(raw)
                parse_draft(json.dumps(result["draft"]), payload["assetVersionId"])
                return result
            finally:
                # Also terminate any descendants remaining after an early parent exit.
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                process.wait(timeout=5)


def run_once(api: HarnessApi, timeout_seconds: int = 120, execute=execute_bounded) -> bool:
    task = api.claim()
    if task is None:
        return False
    stop = threading.Event()
    cancelled = threading.Event()

    def renew():
        while not stop.wait(5):
            try:
                api.lease(task, "heartbeat")
            except httpx.HTTPError:
                cancelled.set()
                return

    thread = threading.Thread(target=renew, daemon=True)
    thread.start()
    try:
        result = execute(task["payload"], cancelled, timeout_seconds)
        if not cancelled.is_set():
            api.lease(task, "complete", result=result)
    except Exception:
        if not cancelled.is_set():
            try:
                api.lease(task, "fail", errorCode="HARNESS_PLAN_FAILED")
            except httpx.HTTPError:
                pass  # Lease recovery owns a disconnected or cancelled task.
    finally:
        stop.set()
        thread.join(timeout=9)
    return True
