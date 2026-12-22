import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
import shutil
import uuid
import httpx
from .contracts import PlanInput, enforce_context_constraints, parse_draft
from .native import stop_runtime, trace_root
from .managed_settings import MODEL_FIELDS, preset_mode
from .preset import preset_plan, preset_vision
from .history_metadata import write_history_metadata
from .vision_contracts import (
    MAX_IMAGE_BYTES, VisionImage, VisionTaskInput, image_from_response, vision_result,
)


def reference_vision_enabled():
    return preset_mode() or (
        os.environ.get("HARNESS_PROVIDER") == "proxy"
        and os.environ.get("HARNESS_VISION_ENABLED", "").lower() == "true"
        and os.environ.get("HARNESS_VISION_PROXY_SUPPORTED", "").lower() == "true"
    )


def child_environment(task_home: str) -> dict[str, str]:
    """SDK child receives no business token, DB or S3 credential."""
    result = {name: os.environ[name] for name in (
        "PATH", "LANG", "LC_ALL", "TMPDIR", "SYSTEMROOT",
    ) if name in os.environ}
    if not preset_mode():
        result.update({key: os.environ[key] for key in MODEL_FIELDS if key in os.environ})
    result["HARNESS_PROVIDER"] = "proxy"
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
        capabilities = ["AGENT_PLAN"]
        if reference_vision_enabled():
            capabilities.append("REFERENCE_VISION")
        if preset_mode():
            capabilities.append("PRESET_V1")
        return self.post("tasks/claim", {
            "workerId": self.runner_id, "capabilities": capabilities,
        })

    def lease(self, task, action, **extra):
        return self.post(f"tasks/{task['id']}/{action}",
                         {"leaseToken": task["leaseToken"], **extra})

    def vision_image(self, task, payload: VisionTaskInput, cancelled: threading.Event):
        with self.http.stream(
            "GET", f"/internal/harness/tasks/{task['id']}/vision-image",
            headers={"X-Task-Lease": task["leaseToken"]},
        ) as response:
            response.raise_for_status()
            length = response.headers.get("Content-Length")
            if length is not None and not 0 < int(length) <= MAX_IMAGE_BYTES:
                raise ValueError("NORMALIZED_IMAGE_BYTE_LIMIT")
            body = bytearray()
            for chunk in response.iter_bytes():
                if cancelled.is_set():
                    raise TimeoutError("VISION_CANCELLED")
                body.extend(chunk)
                if len(body) > MAX_IMAGE_BYTES:
                    raise ValueError("NORMALIZED_IMAGE_BYTE_LIMIT")
            return image_from_response(payload, bytes(body), response.headers)


def retain_native_history(home: str, traces: Path, session_id: str) -> None:
    """Copy only genuine completed SDK JSONL; no profile, auth, env, or home files."""
    source = Path(home) / "home/sessions"
    for log in source.glob(f"*/{session_id}/session.v[34].jsonl"):
        if any(item.is_symlink() for item in (log, log.parent, log.parent.parent)):
            continue
        if not log.is_file() or not 0 < log.stat().st_size <= 16 * 1024 * 1024:
            continue
        destination = traces / "sessions" / log.parent.parent.name / session_id
        destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        staging = Path(tempfile.mkdtemp(prefix=".pending-", dir=destination.parent))
        try:
            shutil.copyfile(log, staging / log.name)
            (staging / log.name).chmod(0o600)
            staging.rename(destination)
        finally:
            if staging.exists():
                shutil.rmtree(staging)


def execute_bounded(payload: dict, cancelled: threading.Event, seconds: int,
                    *, task_id: str | None = None) -> dict:
    validated = PlanInput.model_validate(payload)
    if preset_mode():
        if cancelled.is_set() or seconds <= 0:
            raise TimeoutError("HARNESS_CANCELLED_OR_TIMED_OUT")
        return preset_plan(validated)
    traces = trace_root()
    # Task id is metadata only, never a filesystem path or model credential.
    safe_task = re.sub(r"[^A-Za-z0-9_-]", "", str(task_id or ""))[:64]
    session_id = "plan-" + (safe_task + "-" if safe_task else "") + uuid.uuid4().hex
    metrics = None
    completed = False
    with tempfile.TemporaryDirectory(prefix="aifix-plan-") as home:
        # All SDK descendants inherit this process group. The owner kills it on cancellation/timeout.
        with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
            env = child_environment(home)
            env.update(AIFIX_SESSION_ID=session_id,
                       AIFIX_TRACE_WORKSPACE=str(traces / "workspace"))
            process = subprocess.Popen(
                [sys.executable, "-m", "aifix_harness.execute"],
                stdin=subprocess.PIPE, stdout=stdout, stderr=stderr,
                env=env, cwd=home, start_new_session=os.name == "posix",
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
                metrics = result.pop("planningMetrics", None)
                parsed = parse_draft(json.dumps(result["draft"]), payload["assetVersionId"])
                if enforce_context_constraints(parsed, validated) != parsed:
                    raise ValueError("HARNESS_CONTEXT_CONSTRAINTS_NOT_ENFORCED")
                completed = True
                return result
            finally:
                # Also terminate any descendants remaining after an early parent exit.
                try:
                    stop_runtime(process, force=True)
                except ProcessLookupError:
                    pass
                process.wait(timeout=5)
                retain_native_history(home, traces, session_id)
                write_history_metadata(traces, session_id, payload, task_id, metrics, completed)


def execute_vision_bounded(payload: dict, image: dict, cancelled: threading.Event, seconds: int,
                           *, task_id: str | None = None) -> dict:
    """A separate disposable SDK image session; never retain it in Native Viewer."""
    if not reference_vision_enabled():
        raise ValueError("HARNESS_VISION_DISABLED")
    if cancelled.is_set() or seconds <= 0:
        raise TimeoutError("HARNESS_VISION_CANCELLED_OR_TIMED_OUT")
    validated = VisionTaskInput.model_validate(payload)
    checked_image = VisionImage.model_validate(image)
    if preset_mode():
        return preset_vision(validated, checked_image)
    if os.environ.get("HARNESS_PROVIDER") != "proxy" or (
            validated.model != os.environ.get("AI_PROXY_MODEL")):
        raise ValueError("VISION_PROVIDER_OR_MODEL_MISMATCH")
    safe_task = re.sub(r"[^A-Za-z0-9_-]", "", str(task_id or ""))[:64]
    session_id = "reference-vision-" + (safe_task + "-" if safe_task else "") + uuid.uuid4().hex
    with tempfile.TemporaryDirectory(prefix="aifix-reference-vision-") as home:
        with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
            env = child_environment(home)
            env["AIFIX_SESSION_ID"] = session_id
            process = subprocess.Popen(
                [sys.executable, "-m", "aifix_harness.vision_execute"],
                stdin=subprocess.PIPE, stdout=stdout, stderr=stderr,
                env=env, cwd=home, start_new_session=os.name == "posix",
            )
            try:
                process.stdin.write(json.dumps({
                    "task": validated.model_dump(), "image": checked_image.model_dump(),
                }, ensure_ascii=False).encode())
                process.stdin.close()
                deadline = time.monotonic() + seconds
                while process.poll() is None:
                    if cancelled.wait(.2) or time.monotonic() >= deadline:
                        raise TimeoutError("HARNESS_VISION_CANCELLED_OR_TIMED_OUT")
                    if stdout.tell() > 65536 or stderr.tell() > 1048576:
                        raise ValueError("HARNESS_VISION_OUTPUT_TOO_LARGE")
                stdout.seek(0)
                raw = stdout.read(65537)
                if process.returncode or len(raw) > 65536:
                    raise ValueError("HARNESS_VISION_EXECUTION_FAILED")
                result = json.loads(raw)
                if result != vision_result(validated, checked_image, result.get("result")):
                    raise ValueError("HARNESS_VISION_RESULT_IDENTITY_MISMATCH")
                if cancelled.is_set():
                    raise TimeoutError("HARNESS_VISION_CANCELLED")
                return result
            finally:
                try:
                    stop_runtime(process, force=True)
                except ProcessLookupError:
                    pass
                process.wait(timeout=5)
                # Unlike AGENT_PLAN, no retain_native_history or shared trace root.
                # Temporary SDK attachments and JSONL disappear with this directory.


def run_once(api: HarnessApi, timeout_seconds: int = 120, execute=execute_bounded,
             vision_execute=execute_vision_bounded) -> bool:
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
        kind = task.get("type", "AGENT_PLAN")
        # During a rolling restart, a job from the other mode must never be
        # dispatched to the wrong provider (even before fetching a reference).
        inputs = dict(task["payload"])
        if inputs.pop("presetMode", False) is not preset_mode():
            raise ValueError("HARNESS_MODE_MISMATCH")
        if kind == "REFERENCE_VISION":
            if not reference_vision_enabled():
                raise ValueError("HARNESS_VISION_DISABLED")
            payload = VisionTaskInput.model_validate(inputs)
            image = api.vision_image(task, payload, cancelled)
            result = vision_execute(payload.model_dump(), image.model_dump(), cancelled,
                                    timeout_seconds, task_id=task["id"])
        elif kind == "AGENT_PLAN":
            result = (execute(inputs, cancelled, timeout_seconds, task_id=task["id"])
                      if execute is execute_bounded else
                      execute(inputs, cancelled, timeout_seconds))
        else:
            raise ValueError("UNSUPPORTED_HARNESS_TASK_TYPE")
        if not cancelled.is_set():
            api.lease(task, "complete", result=result)
    except Exception:
        if not cancelled.is_set():
            try:
                api.lease(task, "fail", errorCode=(
                    "HARNESS_VISION_FAILED" if task.get("type") == "REFERENCE_VISION"
                    else "HARNESS_PLAN_FAILED"))
            except httpx.HTTPError:
                pass  # Lease recovery owns a disconnected or cancelled task.
    finally:
        stop.set()
        thread.join(timeout=9)
    return True
