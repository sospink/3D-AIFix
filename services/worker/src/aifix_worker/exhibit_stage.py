"""Claim one local FBX merge. Supplier credentials stay with the Java coordinator."""

from pathlib import Path
import os
import subprocess
import sys
import tempfile
import httpx


def merge_once(api):
    base = "/internal/worker/showcase-stages"
    claim = api.http.post(base + "/claim")
    if claim.status_code in (204, 404):
        return False
    claim.raise_for_status()
    task = claim.json()["data"]
    base += "/" + task["id"]
    headers = {"X-Task-Lease": task["leaseToken"]}
    try:
        with tempfile.TemporaryDirectory(prefix="reform-exhibit-") as directory:
            root = Path(directory)
            check = task.get("phase") == "CHECKING"
            inputs = [("SOURCE", "source.glb"), ("MODEL", "appearance.glb")]
            if not check:
                inputs.append(("FBX", "motion.fbx"))
            for kind, name in inputs:
                with api.http.stream(
                    "GET", base + "/input/" + kind, headers=headers, timeout=70
                ) as reply:
                    reply.raise_for_status()
                    size = 0
                    with (root / name).open("wb") as out:
                        for chunk in reply.iter_bytes():
                            size += len(chunk)
                            if size > 128 * 1024 * 1024:
                                raise ValueError("INPUT_SIZE_LIMIT")
                            out.write(chunk)
                api.http.post(base + "/heartbeat", headers=headers).raise_for_status()
            if check:
                from .exhibit_motion import compatible_inputs

                try:
                    compatible_inputs(root / "source.glb", root / "appearance.glb")
                except (ValueError, KeyError, IndexError, TypeError, OverflowError) as exc:
                    code = str(exc)
                    raise ValueError(
                        code if code.startswith("EXHIBIT_") else "EXHIBIT_INVALID_MESH"
                    ) from exc
                api.http.post(base + "/checked", headers=headers).raise_for_status()
                return True
            child_env = {
                k: os.environ[k]
                for k in ("PATH", "LANG", "BLENDER_BIN", "EXHIBIT_BLENDER")
                if k in os.environ
            }
            child_env.update(HOME=directory, TMPDIR=directory, OMP_NUM_THREADS="1")
            with subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "aifix_worker.exhibit_motion",
                    "--source",
                    str(root / "source.glb"),
                    "--appearance",
                    str(root / "appearance.glb"),
                    "--motion",
                    str(root / "motion.fbx"),
                    "--output",
                    str(root / "result.glb"),
                ],
                cwd=directory,
                env=child_env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            ) as proc:
                try:
                    for _ in range(30):
                        try:
                            code = proc.wait(timeout=10)
                            if code:
                                raise ValueError("BINDING_FAILED")
                            break
                        except subprocess.TimeoutExpired:
                            api.http.post(base + "/heartbeat", headers=headers).raise_for_status()
                    else:
                        raise ValueError("MERGE_TIMEOUT")
                finally:
                    if proc.poll() is None:
                        import signal

                        os.killpg(proc.pid, signal.SIGKILL)
                        proc.wait()
            with (root / "result.glb").open("rb") as stream:
                api.http.post(
                    base + "/complete",
                    headers=headers,
                    files={"file": ("animation.glb", stream, "model/gltf-binary")},
                    timeout=90,
                ).raise_for_status()
    except (OSError, ValueError) as exc:
        code = str(exc) if isinstance(exc, ValueError) else "LOCAL_IO_ERROR"
        api.http.post(base + "/fail", headers=headers, json={"errorCode": code}).raise_for_status()
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code != 409:
            raise
    return True
