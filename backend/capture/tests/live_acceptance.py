#!/usr/bin/env python3
"""Opt-in real upload/Worker acceptance using isolated fixture data; never calls a model."""
from __future__ import annotations

from contextlib import redirect_stdout
from datetime import datetime, timezone
import hashlib
import io
import json
import os
from pathlib import Path
import secrets
import shutil
import sys
import time
import uuid

from aifix_capture.cli import main as capture
from aifix_capture.client import Api, CHUNK_BYTES
from aifix_capture.files import snapshot
from aifix_capture.state import State
from aifix_capture.sync import Sync

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(ROOT / "backend/scripts"), str(ROOT / "backend/tests/integration")]
from dev import environment  # noqa: E402
from negative_api import Client, decoded, ensure  # noqa: E402


def main():
    config = environment()
    base = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    run = uuid.uuid4().hex[:10]
    output = ROOT / ".run/capture-acceptance" / run
    previous_umask = os.umask(0o077)
    output.mkdir(parents=True, mode=0o700)
    source, state_dir = output / "exports", output / "state"
    source.mkdir(mode=0o700)
    admin, owner = Client(base), Client(base)
    api = None
    report = {"runId": run, "source": "REAL_DIRECTORY_CAPTURE_HTTP_AND_WORKER",
              "modelCallsMade": False, "checks": [], "status": "RUNNING"}
    username, password = "capture_" + run, "C9!" + secrets.token_urlsafe(20)
    old_password = os.environ.get("AIFIX_CAPTURE_PASSWORD")

    def passed(name):
        report["checks"].append({"name": name, "status": "PASS"})
        print("PASS " + name, flush=True)

    def cli(mode="--once", **_kwargs):
        stream = io.StringIO()
        args = [mode, "--directory", str(source), "--endpoint", base, "--project", project_id,
                "--username", username, "--state-dir", str(state_dir), "--stable-seconds", "0.1"]
        with redirect_stdout(stream):
            code = capture(args)
        events = [json.loads(line) for line in stream.getvalue().splitlines() if line.strip()]
        # Do not serialize credentials or server sessions into acceptance evidence.
        ensure(password not in stream.getvalue(), "Credential reached command output")
        return code, events

    def ready(asset_id):
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            asset = decoded(owner.call("GET", "/assets/" + asset_id))
            if asset["status"] == "READY":
                ensure(any(row["kind"] == "CANONICAL" for row in asset["versions"]),
                       "Analysis did not create canonical mesh")
                ensure(sum(task["taskType"] == "ANALYZE_MODEL" for task in asset["tasks"]) == 1,
                       "One imported asset created duplicate analysis tasks")
                return asset
            ensure(asset["status"] not in ("FAILED", "CANCELLED"), "Worker analysis failed")
            time.sleep(0.25)
        raise AssertionError("Worker did not finish analysis in 90 seconds")

    try:
        admin.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        admin.call("POST", "/users", expected=(201,), json_body={
            "username": username, "password": password, "displayName": "目录接入验收 " + run,
            "role": "MEMBER"})
        owner.login(username, password)
        project = decoded(owner.call("POST", "/projects", expected=(201,), json_body={
            "name": "原厂导出目录接入验收 " + run,
            "description": "合成输入，验证目录文件稳定、幂等、续传和真实分析；不控制扫描仪。"}))
        project_id = project["id"]
        report.update({"projectId": project_id, "username": username})
        os.environ["AIFIX_CAPTURE_PASSWORD"] = password

        fixture = ROOT / "backend/tests/fixtures/models/ply-open-box-ascii.ply"
        shutil.copyfile(fixture, source / "folder-sample.ply")
        code, events = cli()
        ensure(code == 0, "Initial capture command failed")
        asset1 = next(event["assetId"] for event in events if event["event"] == "ASSET_CREATED")
        analysis1 = ready(asset1)
        canonical1 = next(row for row in analysis1["versions"] if row["kind"] == "CANONICAL")
        ensure(canonical1["analysis"]["faceCount"] == 10, "PLY mesh was not actually analyzed")
        passed("foreground_cli_uploads_stable_ply_and_actual_worker_creates_canonical_mesh")

        code, events = cli()
        ensure(code == 0 and any(event["event"] == "ALREADY_SYNCED" for event in events),
               "Second process did not reuse completed local record")
        ensure(decoded(owner.call("GET", "/assets?projectId=" + project_id))["total"] == 1,
               "Unchanged file was duplicated")
        passed("new_process_skips_same_file_without_creating_duplicate_asset")

        raw = (ROOT / "backend/tests/fixtures/models/storage-lid-damaged.obj").read_bytes()
        padding = b"# capture-fixture-padding " + b"x" * 160 + b"\n"
        large = raw + b"\n" + padding * (CHUNK_BYTES // len(padding) + 1)
        (source / "partial.obj").write_bytes(large)
        api = Api(base)
        api.login(username, password)
        with State(state_dir) as state:
            sync = Sync(api, state, source, project_id, units="mm", up_axis="Z",
                        emit=lambda _: None, sleep=lambda _: None)
            file = snapshot(source, "partial.obj")
            metadata = sync.metadata(file)
            # CLI options in this run use Y-up, so use the same settings in the
            # deliberate partial session; the model still goes through real normalization.
            metadata["upAxis"] = "Y"
            row = state.create(sync.namespace, file.relative, metadata, mtime_ns=file.mtime_ns)
            session = api.create(metadata, row["idempotency_key"])
            first = large[:CHUNK_BYTES]
            api.chunk(session["id"], 0, first, hashlib.sha256(first).hexdigest())
            state.update(row, state="PAUSED", session_id=session["id"])
            partial_id = session["id"]
        api.close()
        api = None
        code, events = cli()
        ensure(code == 0, "Resume command failed")
        asset2 = next(event["assetId"] for event in events
                      if event["event"] == "ASSET_CREATED" and event["path"] == "partial.obj")
        ready(asset2)
        partial = decoded(owner.call("GET", "/upload-sessions/" + partial_id))
        ensure(partial["status"] == "COMPLETED" and partial["assetId"] == asset2,
               "Resume did not complete original session")
        ensure(len(partial["uploadedChunks"]) == 2
               and partial["uploadedChunks"][0]["sha256"] == hashlib.sha256(first).hexdigest(),
               "Resume lost the confirmed first chunk")
        passed("real_two_chunk_partial_upload_survives_process_restart_and_reuses_original_session")

        shutil.copyfile(fixture, source / "unknown-complete.ply")
        api = Api(base)
        api.login(username, password)
        with State(state_dir) as state:
            sync = Sync(api, state, source, project_id, units="mm", up_axis="Y",
                        emit=lambda _: None, sleep=lambda _: None)
            file = snapshot(source, "unknown-complete.ply")
            metadata = sync.metadata(file)
            row = state.create(sync.namespace, file.relative, metadata, mtime_ns=file.mtime_ns)
            session = api.create(metadata, row["idempotency_key"])
            content = (source / file.relative).read_bytes()
            api.chunk(session["id"], 0, content, hashlib.sha256(content).hexdigest())
            result = api.complete(session["id"])
            # Deliberately model a process dying after HTTP complete and before
            # the durable local COMPLETED update.
            state.update(row, state="UPLOADING", session_id=session["id"])
            asset3 = result["id"]
        api.close()
        api = None
        code, events = cli()
        ensure(code == 0 and any(event.get("assetId") == asset3 for event in events),
               "Uncertain completion did not recover existing asset")
        ready(asset3)
        ensure(decoded(owner.call("GET", "/assets?projectId=" + project_id))["total"] == 3,
               "Uncertain completion created an extra asset")
        passed("completed_response_unknown_recovers_same_asset_without_duplicate_analysis")

        del os.environ["AIFIX_CAPTURE_PASSWORD"]
        code, events = cli("--status")
        ensure(code == 0 and sum(event["state"] == "COMPLETED" for event in events) == 3,
               "Local status requires credentials or lost completed records")
        passed("private_ledger_status_is_readable_without_credentials")
        os.environ["AIFIX_CAPTURE_PASSWORD"] = password

        project = decoded(owner.call("GET", "/projects/" + project_id))
        owner.call("POST", "/projects/" + project_id + "/archive",
                   json_body={"revision": project["revision"], "reason": "目录接入验收完成，封存合成输入。"})
        shutil.copyfile(fixture, source / "blocked.ply")
        code, events = cli()
        ensure(code == 2 and events[-1]["code"] == "CONFLICT",
               "Archived project did not stop command")
        ensure(decoded(owner.call("GET", "/assets?projectId=" + project_id))["total"] == 3,
               "Archived project accepted new content")
        passed("archived_project_stops_current_run_without_repeating_writes")

        report.update({"status": "PASS", "assetIds": [asset1, asset2, asset3],
                       "partialSessionId": partial_id, "sourcePlyFaces": 10,
                       "largeSourceBytes": len(large), "projectArchived": True,
                       "statePermissions": {path.name: oct(path.stat().st_mode & 0o777)
                                            for path in state_dir.iterdir()}})
    except Exception as error:
        report.update({"status": "FAIL", "errorType": type(error).__name__,
                       "error": str(error) if password not in str(error) else "Credential redacted"})
        raise
    finally:
        if old_password is None:
            os.environ.pop("AIFIX_CAPTURE_PASSWORD", None)
        else:
            os.environ["AIFIX_CAPTURE_PASSWORD"] = old_password
        if api is not None:
            api.close()
        owner.close()
        admin.close()
        report["finishedAt"] = datetime.now(timezone.utc).isoformat()
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        os.umask(previous_umask)
        print(str(output / "report.json"))


if __name__ == "__main__":
    main()
