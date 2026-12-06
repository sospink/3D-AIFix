import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import threading
import time


class GeometryFailure(ValueError):
    pass


def execute_task(api, task: dict, lost: threading.Event, timeout_seconds=120) -> dict:
    with tempfile.TemporaryDirectory(prefix="aifix-mesh-") as temporary:
        root = Path(temporary)
        source = root / "input.model"
        api.download_input(task, source)
        env = {key: os.environ[key] for key in ("PATH", "LANG", "LC_ALL", "TMPDIR")
               if key in os.environ}
        env.update(HOME=temporary, OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1")
        with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
            child = subprocess.Popen(
                [sys.executable, "-m", "aifix_worker.geometry.execute"],
                stdin=subprocess.PIPE, stdout=stdout, stderr=stderr,
                cwd=temporary, env=env, start_new_session=True,
            )
            try:
                child.stdin.write(json.dumps({
                    "input": str(source), "output": str(root / "output"),
                    "type": task["type"], "payload": task["payload"],
                }).encode())
                child.stdin.close()
                deadline = time.monotonic() + timeout_seconds
                while child.poll() is None:
                    if lost.wait(.1):
                        raise GeometryFailure("TASK_LEASE_LOST")
                    if time.monotonic() >= deadline:
                        raise GeometryFailure("GEOMETRY_TIMEOUT")
                    if stdout.tell() > 2 * 1024 * 1024 or stderr.tell() > 1024 * 1024:
                        raise GeometryFailure("GEOMETRY_OUTPUT_LIMIT")
                stdout.seek(0)
                try:
                    result = json.loads(stdout.read(2 * 1024 * 1024 + 1))
                except (ValueError, UnicodeDecodeError):
                    raise GeometryFailure("GEOMETRY_PROCESSING_FAILED") from None
                if child.returncode:
                    raise GeometryFailure(result.get("errorCode", "GEOMETRY_PROCESSING_FAILED"))
                if lost.is_set():
                    raise GeometryFailure("TASK_LEASE_LOST")
                artifacts = {}
                for role, location in result["files"].items():
                    file = Path(location).resolve()
                    if file.parent != (root / "output").resolve() or not file.is_file():
                        raise GeometryFailure("INVALID_ARTIFACT_PATH")
                    artifacts[role] = api.upload_artifact(task, role, file)
                result["result"]["artifacts"] = artifacts
                return result["result"]
            finally:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                child.wait(timeout=5)
