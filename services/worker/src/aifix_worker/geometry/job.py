import json
import os
from pathlib import Path
import signal
import shutil
import subprocess
import sys
import tempfile
import threading
import time

from .preset_assembly import preset_enabled
from .progress import ProgressRelay


class GeometryFailure(ValueError):
    pass


MAX_GROUP_RSS_KIB = 4 * 1024 * 1024


def process_group_rss_kib(group):
    """Include native helpers spawned by the geometry child on Linux and macOS."""
    if sys.platform.startswith("linux"):
        rss_pages = 0
        for entry in Path("/proc").glob("[0-9]*/stat"):
            try:
                # The command field may contain spaces and parentheses.
                fields = entry.read_text().rsplit(")", 1)[1].split()
            except (FileNotFoundError, ProcessLookupError, PermissionError):
                continue
            if int(fields[2]) == group:
                rss_pages += int(fields[21])
        return rss_pages * os.sysconf("SC_PAGE_SIZE") // 1024
    result = subprocess.run(["ps", "-axo", "pgid=,rss="], capture_output=True,
                            timeout=3, check=True)
    rows = (line.split() for line in result.stdout.splitlines())
    return sum(int(rss) for pgid, rss in rows if int(pgid) == group)


def execute_task(api, task: dict, lost: threading.Event, timeout_seconds=420) -> dict:
    if "builtinReference" in task["payload"] and "presetAssembly" not in task["payload"]:
        raise GeometryFailure("PRESET_ASSEMBLY_INPUT_MISMATCH")
    with tempfile.TemporaryDirectory(prefix="aifix-mesh-") as temporary:
        root = Path(temporary)
        source = root / "input.model"
        progress = ProgressRelay(api, task, root)
        progress.send("READING", 0)
        api.download_input(task, source)
        if shutil.disk_usage(root).free < max(256 * 1024**2, source.stat().st_size * 4):
            raise GeometryFailure("INSUFFICIENT_WORKER_DISK")
        env = {key: os.environ[key] for key in ("PATH", "LANG", "LC_ALL", "TMPDIR")
               if key in os.environ}
        env.update(HOME=temporary, OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1")
        if "presetAssembly" in task["payload"]:
            if task["type"] != "ANALYZE_MODEL" or not preset_enabled():
                raise GeometryFailure("PRESET_ASSEMBLY_DISABLED")
            location = os.environ.get("AIFIX_PRESET_ASSEMBLY_PATH")
            if not location:
                raise GeometryFailure("PRESET_ASSEMBLY_UNAVAILABLE")
            env.update(AIFIX_PRESET_MODE="true", AIFIX_PRESET_ASSEMBLY_PATH=str(Path(location).absolute()))
        progress.send("ANALYZING", 0)
        with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
            child = subprocess.Popen(
                [sys.executable, "-m", "aifix_worker.geometry.execute"],
                stdin=subprocess.PIPE, stdout=stdout, stderr=stderr,
                cwd=temporary, env=env, start_new_session=True,
            )
            try:
                child.stdin.write(json.dumps({
                    "input": str(source), "output": str(root / "output"),
                    "reportProgress": progress.enabled,
                    "type": task["type"], "payload": task["payload"],
                }).encode())
                child.stdin.close()
                deadline = time.monotonic() + timeout_seconds
                next_memory_check = time.monotonic() + 1
                while child.poll() is None:
                    if lost.wait(.1):
                        raise GeometryFailure("TASK_LEASE_LOST")
                    progress.read()
                    if time.monotonic() >= deadline:
                        raise GeometryFailure("GEOMETRY_TIMEOUT")
                    if time.monotonic() >= next_memory_check:
                        if process_group_rss_kib(child.pid) > MAX_GROUP_RSS_KIB:
                            raise GeometryFailure("GEOMETRY_MEMORY_LIMIT")
                        next_memory_check = time.monotonic() + 1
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
                if progress.enabled:
                    progress.read()
                    progress.send("PUBLISHING", len(task["payload"]["parameters"]["boundaryLoopIds"]))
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
