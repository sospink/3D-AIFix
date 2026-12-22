#!/usr/bin/env python3
"""Independent live resumable-upload/PLY checks; no model calls or fake worker results."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import struct
import subprocess
import sys
import time
import uuid

from context_api import wait_analysis
from negative_api import Client, decoded, ensure

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from dev import environment  # noqa: E402

CHUNK = 8 * 1024 * 1024
VERTICES = [
    (-10, 0, -10), (10, 0, -10), (10, 0, 10), (-10, 0, 10),
    (-10, 3, -10), (10, 3, -10), (10, 3, 10), (-10, 3, 10),
]
FACES = [(0, 1, 2, 3), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def ply_binary(order):
    encoding = "binary_little_endian" if order == "<" else "binary_big_endian"
    header = (
        f"ply\nformat {encoding} 1.0\ncomment independent synthetic open box\n"
        "element vertex 8\nproperty float x\nproperty float y\nproperty float z\n"
        "element face 5\nproperty list uchar int vertex_indices\nend_header\n"
    ).encode()
    return header + b"".join(struct.pack(order + "fff", *v) for v in VERTICES) + b"".join(
        struct.pack(order + "Biiii", 4, *f) for f in FACES
    )


def mysql(config, sql):
    """Private credential stays in child environment; only test-owned rows may be changed."""
    ensure(config.get("DB_NAME", "reform_aifix") == "reform_aifix", "Wrong database scope")
    executable = shutil.which("mysql")
    ensure(bool(executable), "mysql client required for independent ledger verification")
    env = os.environ.copy()
    env["MYSQL_PWD"] = config["DB_PASSWORD"]
    result = subprocess.run(
        [executable, "--host", config.get("DB_HOST", "127.0.0.1"),
         "--port", config.get("DB_PORT", "3306"), "--user", config["DB_USERNAME"],
         "--database", "reform_aifix", "--batch", "--raw", "--skip-column-names",
         "--connect-timeout=5", "-e", sql],
        env=env, capture_output=True, text=True, check=False,
    )
    ensure(result.returncode == 0, "Scoped database verification failed")
    return result.stdout.strip()


def sql_id(value):
    ensure(bool(value) and all(c.isalnum() or c in "_-" for c in value), "Unsafe fixture identifier")
    return "'" + value + "'"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expiry-fixture", action="store_true",
                        help="Explicitly advance only this run's upload-session expiry in MySQL.")
    args = parser.parse_args()
    config = environment()
    base = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    run_id = uuid.uuid4().hex[:10]
    output = ROOT / ".run/upload-sessions-negative" / run_id
    output.mkdir(parents=True, exist_ok=True)
    clients = []
    owned_sessions = []
    report = {
        "runId": run_id, "source": "INDEPENDENT_REAL_UPLOAD_PLY_API",
        "modelCallsMade": False, "workerResultsSynthesized": False,
        "databaseWritesThroughApiOnly": not args.expiry_fixture,
        "expiryFixtureRequested": args.expiry_fixture, "checks": [], "status": "RUNNING",
        "notTested": [
            "physical_scanner_accuracy", "point_cloud_surface_reconstruction",
            "process_crash_during_s3_put", "physical_s3_orphan_deletion",
        ],
    }

    def client():
        value = Client(base)
        clients.append(value)
        return value

    def passed(name, **evidence):
        report["checks"].append({"name": name, "status": "PASS", **evidence})
        print("PASS " + name, flush=True)
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))

    try:
        admin = client()
        admin.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        people = {}
        for role in ("owner", "editor", "viewer", "reviewer", "outsider", "quota"):
            username = "up_" + run_id + "_" + role
            password = "U9!" + secrets.token_urlsafe(20)
            admin.call("POST", "/users", expected=(201,), json_body={
                "username": username, "displayName": "独立上传验收 " + role,
                "password": password, "role": "MEMBER",
            })
            account = client()
            account.login(username, password)
            people[role] = {"username": username, "password": password, "client": account}
        owner = people["owner"]["client"]
        editor = people["editor"]["client"]
        viewer = people["viewer"]["client"]
        reviewer = people["reviewer"]["client"]
        outsider = people["outsider"]["client"]
        quota = people["quota"]["client"]
        project = decoded(owner.call("POST", "/projects", expected=(201,), json_body={
            "name": "分块上传独立验收 " + run_id,
            "description": "隔离合成文件，仅验证协议与实际格式解析，不代表真实扫描。",
        }))
        project_id = project["id"]
        report["projectId"] = project_id
        for role in ("editor", "viewer", "reviewer", "quota"):
            owner.call("PUT", f"/projects/{project_id}/members/{people[role]['username']}",
                       json_body={"role": "EDITOR" if role == "quota" else role.upper()})
        tiny = b"v 0 0 0\nv 20 0 0\nv 0 0 20\nf 1 3 2\n"

        def metadata(data=tiny, name="独立合成网格", filename="source.obj", **patch):
            return {"projectId": project_id, "name": name, "filename": filename,
                    "sizeBytes": len(data), "sha256": sha(data), "units": "mm", "upAxis": "Y",
                    "idempotencyKey": uuid.uuid4().hex, **patch}

        def create(body=None, account=owner):
            value = decoded(account.call("POST", "/upload-sessions", expected=(201,),
                                         json_body=body or metadata()))
            owned_sessions.append((value["id"], account))
            return value

        def get_session(session, account=owner):
            return decoded(account.call("GET", "/upload-sessions/" + session["id"]))

        def put_chunk(session, index, data, account=owner, expected=(200,), supplied_hash=None):
            return account.call("PUT", f"/upload-sessions/{session['id']}/chunks/{index}",
                                expected=expected, data={"sha256": supplied_hash or sha(data)},
                                files={"file": ("chunk.bin", data, "application/octet-stream")})

        def complete(session, account=owner, expected=(200,)):
            return account.call("POST", f"/upload-sessions/{session['id']}/complete",
                                expected=expected, json_body={})

        anonymous = client()
        anonymous.call("GET", "/upload-sessions?projectId=" + project_id, expected=(401,))
        anonymous.call("POST", "/upload-sessions", expected=(403,), json_body=metadata(), csrf=False)
        for account, status in ((viewer, 403), (reviewer, 403), (outsider, 404)):
            account.call("POST", "/upload-sessions", expected=(status,), json_body=metadata())
        session = create()
        for account in (editor, admin, outsider):
            account.call("GET", "/upload-sessions/" + session["id"], expected=(404,))
            account.call("POST", f"/upload-sessions/{session['id']}/complete",
                         expected=(404,), json_body={})
            account.call("DELETE", "/upload-sessions/" + session["id"], expected=(404,))
        ensure(not decoded(viewer.call("GET", "/upload-sessions?projectId=" + project_id))["items"],
               "Another user's session leaked through list")
        passed("authentication_csrf_current_roles_and_per_user_session_isolation")

        for patch in ({"sizeBytes": True}, {"sizeBytes": "1"}, {"sizeBytes": 1.5},
                      {"sizeBytes": 0}, {"filename": "../escape.obj"}, {"filename": "bad.exe"},
                      {"sha256": "x" * 64}, {"idempotencyKey": "short"}, {"upAxis": "Q"}):
            owner.call("POST", "/upload-sessions", expected=(400,), json_body=metadata(**patch))
        owner.call("POST", "/upload-sessions", expected=(413,),
                   json_body=metadata(sizeBytes=100 * 1024 * 1024 + 1))
        missing = metadata()
        missing.pop("sha256")
        owner.call("POST", "/upload-sessions", expected=(400,), json_body=missing)
        owner.call("POST", "/upload-sessions", expected=(400,),
                   json_body={**metadata(), "unexpected": True})
        for query in ("status=bad", "status=", "page=0", "size=101"):
            owner.call("GET", "/upload-sessions?projectId=" + project_id + "&" + query,
                       expected=(400,))
        passed("strict_metadata_limits_status_pagination_and_unsafe_paths_rejected")

        body = metadata(filename="原始 空格文件.obj")
        original = create(body)
        duplicate = create(body)
        ensure(original["id"] == duplicate["id"], "Same idempotency key created another session")
        ensure(original["filename"] == body["filename"], "Unicode filename changed")
        created = datetime.fromisoformat(original["createdAt"].replace("Z", "+00:00"))
        expires = datetime.fromisoformat(original["expiresAt"].replace("Z", "+00:00"))
        ensure((expires - created).total_seconds() == 86400, "Session TTL is not 24 hours")
        ensure(original["chunkSizeBytes"] == CHUNK and original["chunkCount"] == 1,
               "Chunk contract differs")
        for patch in ({"name": "different"}, {"units": "cm"}, {"sha256": "0" * 64}):
            owner.call("POST", "/upload-sessions", expected=(409,), json_body={**body, **patch})
        # Keys are user-scoped; authorized editor may use the same literal key independently.
        independent = create(body, editor)
        ensure(independent["id"] != original["id"], "Idempotency key leaked across users")
        second_project = decoded(owner.call("POST", "/projects", expected=(201,), json_body={
            "name": "上传跨项目隔离 " + run_id, "description": "仅验证幂等键项目范围。",
        }))
        second_session = create({**body, "projectId": second_project["id"]})
        ensure(second_session["id"] != original["id"],
               "Idempotency key was incorrectly shared between authorized projects")
        passed("durable_create_idempotency_conflicts_unicode_and_24_hour_contract")

        complete(original, expected=(409,))
        put_chunk(original, -1, tiny, expected=(400,))
        put_chunk(original, 1, tiny, expected=(400,))
        put_chunk(original, 0, tiny + b"x", expected=(400,))
        put_chunk(original, 0, tiny, supplied_hash="0" * 64, expected=(400,))
        ensure(get_session(original)["uploadedBytes"] == 0, "Rejected chunks were persisted")
        put_chunk(original, 0, tiny)
        put_chunk(original, 0, tiny)
        altered = tiny.replace(b"20", b"21")
        put_chunk(original, 0, altered, expected=(409,))
        ensure(len(get_session(original)["uploadedChunks"]) == 1, "Duplicate chunk duplicated rows")
        passed("missing_invalid_and_mismatched_chunks_rejected_duplicate_is_idempotent")

        # Cross-session complete race uses independent sessions for the same authenticated account.
        actors = [client() for _ in range(4)]
        for account in actors:
            account.login(people["owner"]["username"], people["owner"]["password"])
        with ThreadPoolExecutor(max_workers=4) as pool:
            assets = list(pool.map(lambda account: decoded(complete(original, account)), actors))
        ids = {asset["id"] for asset in assets}
        ensure(len(ids) == 1, "Concurrent completes created duplicate assets")
        actual_asset_id = ids.pop()
        again = decoded(complete(original))
        ensure(again["id"] == actual_asset_id, "Repeated complete changed asset")
        asset, _ = wait_analysis(owner, actual_asset_id)
        source = next(version for version in asset["versions"] if version["kind"] == "SOURCE")
        source_file = next(file for file in source["files"] if file["role"] == "source")
        downloaded = owner.call("GET", source_file["contentUrl"].replace("/api/v1", "")).content
        ensure(downloaded == tiny and sha(downloaded) == body["sha256"],
               "Actual stored source does not match input")
        ensure(mysql(config, "SELECT COUNT(*) FROM task_runs WHERE task_type='ANALYZE_MODEL' "
                     f"AND asset_id={sql_id(actual_asset_id)}") == "1",
               "One complete created more than one analysis task")
        owner.call("DELETE", "/upload-sessions/" + original["id"], expected=(409,))
        passed("concurrent_complete_has_one_asset_one_actual_analysis_and_immutable_source",
               assetId=actual_asset_id, sourceSha256=sha(downloaded))

        wrong_body = metadata(sha256="0" * 64)
        wrong_digest = create(wrong_body)
        put_chunk(wrong_digest, 0, tiny)
        complete(wrong_digest, expected=(400,))
        ensure(get_session(wrong_digest)["assetId"] is None, "Bad full hash still created an asset")
        owner.call("DELETE", "/upload-sessions/" + wrong_digest["id"], expected=(204,))
        owner.call("DELETE", "/upload-sessions/" + wrong_digest["id"], expected=(204,))
        put_chunk(wrong_digest, 0, tiny, expected=(409,))
        complete(wrong_digest, expected=(409,))
        same_cancelled = create(wrong_body)
        ensure(same_cancelled["id"] == wrong_digest["id"]
               and same_cancelled["status"] == "CANCELLED", "Cancelled key was revived")
        passed("whole_file_hash_failure_cancellation_and_terminal_sessions_are_not_reused")

        # Genuine two-chunk file: comments are part of original bytes, not fake worker results.
        padding_line = b"#" + b"x" * 1022 + b"\n"
        larger = tiny + padding_line * (CHUNK // len(padding_line) + 2)
        ensure(CHUNK < len(larger) < CHUNK * 2, "Multi-chunk fixture generation failed")
        multi_body = metadata(larger, name="真实断点续传 " + run_id)
        multi = create(multi_body)
        put_chunk(multi, 0, larger[:CHUNK])
        ensure(get_session(multi)["uploadedBytes"] == CHUNK, "First chunk progress incorrect")
        # New HTTP client simulates a fresh browser session; server has the durable resume state.
        resumed = client()
        resumed.login(people["owner"]["username"], people["owner"]["password"])
        restored = get_session(multi, resumed)
        ensure([chunk["index"] for chunk in restored["uploadedChunks"]] == [0],
               "Fresh session did not recover persisted chunk list")
        put_chunk(multi, 1, larger[CHUNK:], resumed)
        resumed_asset = decoded(complete(multi, resumed))
        asset, _ = wait_analysis(resumed, resumed_asset["id"])
        source = next(version for version in asset["versions"] if version["kind"] == "SOURCE")
        source_file = next(file for file in source["files"] if file["role"] == "source")
        saved = resumed.call("GET", source_file["contentUrl"].replace("/api/v1", "")).content
        ensure(sha(saved) == sha(larger) and len(saved) == len(larger),
               "Reassembled multi-chunk source failed independent integrity check")
        passed("actual_multichunk_pause_new_http_session_resume_and_source_integrity",
               fileBytes=len(larger), chunkCount=2, sourceSha256=sha(saved),
               assetId=resumed_asset["id"])

        # Ten simultaneous chunks exercise the real connection pool and durable-intent ledger.
        payload = b"#" + b"x" * (CHUNK - 2) + b"\n"
        concurrent = create(metadata(sizeBytes=CHUNK * 10, sha256="1" * 64,
                                     name="仅分块并发账本 " + run_id))
        with ThreadPoolExecutor(max_workers=10) as pool:
            list(pool.map(lambda index: put_chunk(concurrent, index, payload), range(10)))
        state = get_session(concurrent)
        ensure(len(state["uploadedChunks"]) == 10, "Concurrent chunks were lost")
        gaps = mysql(config, "SELECT COUNT(*) FROM upload_session_chunks c "
                     "LEFT JOIN upload_staging_objects so ON so.object_key=c.object_key "
                     f"WHERE c.session_id={sql_id(concurrent['id'])} AND so.object_key IS NULL")
        ensure(gaps == "0", "Committed chunk lost its durable object intent during concurrent cleanup")
        owner.call("DELETE", "/upload-sessions/" + concurrent["id"], expected=(204,))
        passed("ten_concurrent_chunks_preserve_all_durable_object_intents_without_pool_deadlock")

        for race_index in range(3):
            race = create(metadata(name=f"complete cancel race {run_id} {race_index}"))
            put_chunk(race, 0, tiny)
            with ThreadPoolExecutor(max_workers=2) as pool:
                committed = pool.submit(complete, race, actors[0], (200, 409))
                cancelled = pool.submit(
                    actors[1].call, "DELETE", "/upload-sessions/" + race["id"], (204, 409))
                complete_response, cancel_response = committed.result(), cancelled.result()
            final = get_session(race)
            ensure(final["status"] in ("COMPLETED", "CANCELLED"), "Race left invalid terminal state")
            if final["status"] == "COMPLETED":
                ensure(complete_response.status_code == 200 and cancel_response.status_code == 409,
                       "Complete won but cancel also reported success")
                wait_analysis(owner, final["assetId"])
            else:
                ensure(complete_response.status_code == 409 and cancel_response.status_code == 204,
                       "Cancel won but complete also reported success")
                ensure(final["assetId"] is None, "Cancelled race published an asset")
        passed("three_real_complete_cancel_races_have_one_terminal_winner")

        own_revoke = create(account=editor)
        put_chunk(own_revoke, 0, tiny, editor)
        owner.call("DELETE", f"/projects/{project_id}/members/{people['editor']['username']}",
                   expected=(204,))
        for method, path in (("GET", f"/upload-sessions/{own_revoke['id']}"),
                             ("POST", f"/upload-sessions/{own_revoke['id']}/complete"),
                             ("DELETE", f"/upload-sessions/{own_revoke['id']}")):
            editor.call(method, path, expected=(404,), json_body={} if method == "POST" else None)
        owner.call("PUT", f"/projects/{project_id}/members/{people['editor']['username']}",
                   json_body={"role": "EDITOR"})
        owner.call("DELETE", "/upload-sessions/" + session["id"], expected=(204,))
        editable = create()
        revision = decoded(owner.call("GET", "/projects/" + project_id))["revision"]
        owner.call("POST", f"/projects/{project_id}/archive",
                   json_body={"revision": revision, "reason": "上传会话只读门禁验收"})
        for method, path in (("POST", "/upload-sessions"),
                             ("POST", f"/upload-sessions/{editable['id']}/complete"),
                             ("DELETE", f"/upload-sessions/{editable['id']}")):
            owner.call(method, path, expected=(409,),
                       json_body=metadata() if path == "/upload-sessions" else {})
        put_chunk(editable, 0, tiny, expected=(409,))
        ensure(get_session(editable)["status"] == "OPEN", "Archive changed session metadata")
        ensure(decoded(complete(original))["id"] == actual_asset_id,
               "Completed session was not readable in archived project")
        revision = decoded(owner.call("GET", "/projects/" + project_id))["revision"]
        owner.call("POST", f"/projects/{project_id}/restore", json_body={"revision": revision})
        passed("current_membership_revocation_archived_write_gates_and_completed_read_replay")

        quota_sessions = [create(metadata(name="quota " + str(i)), quota) for i in range(10)]
        quota.call("POST", "/upload-sessions", expected=(409,), json_body=metadata())
        quota.call("DELETE", "/upload-sessions/" + quota_sessions[0]["id"], expected=(204,))
        replacement = create(metadata(name="quota replacement"), quota)
        ensure(replacement["status"] == "OPEN", "Cancellation did not release quota")
        listing = decoded(quota.call("GET", "/upload-sessions?projectId=" + project_id
                                     + "&status=OPEN&page=1&size=3"))
        ensure(listing["total"] == 10 and len(listing["items"]) == 3,
               "Session pagination/OPEN quota inconsistent")
        passed("per_user_ten_open_quota_status_filters_and_pagination_are_real")

        ply_reports = []
        payloads = [("ascii", (ROOT / "backend/tests/fixtures/models/ply-open-box-ascii.ply").read_bytes()),
                    ("binary_little_endian", ply_binary("<")),
                    ("binary_big_endian", ply_binary(">"))]
        for encoding, data in payloads:
            upload = create(metadata(data, name="PLY " + encoding + " " + run_id,
                                     filename=encoding + ".ply"))
            put_chunk(upload, 0, data)
            result = decoded(complete(upload))
            actual, version = wait_analysis(owner, result["id"])
            analysis = version["analysis"]
            ensure(analysis["vertexCount"] == 8 and analysis["faceCount"] == 10,
                   "PLY was not triangulated to the independent expected geometry")
            ensure(analysis["boundaryEdgeCount"] == 4,
                   "PLY open-box boundary differs")
            ensure(analysis["source"]["plyEncoding"] == encoding,
                   "PLY encoding provenance missing")
            source = next(item for item in actual["versions"] if item["kind"] == "SOURCE")
            original_file = next(item for item in source["files"] if item["role"] == "source")
            ensure(sha(owner.call("GET", original_file["contentUrl"].replace("/api/v1", "")).content)
                   == sha(data), "PLY original bytes changed")
            canonical_file = next(item for item in version["files"] if item["role"] == "canonical")
            canonical_bytes = owner.call("GET", canonical_file["contentUrl"].replace("/api/v1", "")).content
            canonical_text = canonical_bytes.decode()
            ensure(sum(line.startswith("v ") for line in canonical_text.splitlines()) == 8,
                   "Canonical download vertex count differs")
            ensure(sum(line.startswith("f ") for line in canonical_text.splitlines()) == 10,
                   "Canonical download face count differs")
            ply_reports.append({"encoding": encoding, "assetId": actual["id"],
                                "canonicalVersionId": version["id"], "sourceSha256": sha(data),
                                "canonicalSha256": sha(canonical_bytes)})
        report["ply"] = ply_reports
        passed("real_ascii_little_big_endian_ply_upload_worker_analysis_and_downloaded_geometry")

        cloud = (b"ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\n"
                 b"property float y\nproperty float z\nend_header\n0 0 0\n1 0 0\n0 1 0\n")
        invalid = create(metadata(cloud, name="point cloud rejection", filename="cloud.ply"))
        put_chunk(invalid, 0, cloud)
        complete(invalid, expected=(400,))
        ensure(get_session(invalid)["assetId"] is None, "Point cloud became a fake mesh")
        passed("pure_point_cloud_is_explicitly_rejected_without_creating_fake_surface_asset")

        if args.expiry_fixture:
            expiring = create(metadata(name="expiry fixture " + run_id))
            put_chunk(expiring, 0, tiny)
            creator = people["owner"]["username"]
            # Double ownership/run guards prevent changing anyone else's current session.
            count = mysql(config, "SELECT COUNT(*) FROM upload_sessions WHERE "
                          f"id={sql_id(expiring['id'])} AND created_by={sql_id(creator)} "
                          f"AND asset_name='expiry fixture {run_id}' AND status='OPEN'")
            ensure(count == "1", "Expiry fixture session ownership guard failed")
            mysql(config, "UPDATE upload_sessions SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 DAY) "
                  f"WHERE id={sql_id(expiring['id'])} AND created_by={sql_id(creator)} "
                  f"AND asset_name='expiry fixture {run_id}' AND status='OPEN'")
            ensure(get_session(expiring)["status"] == "EXPIRED", "Real GET did not observe expiry")
            put_chunk(expiring, 0, tiny, expected=(409,))
            complete(expiring, expected=(409,))
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                pending = mysql(config, "SELECT COUNT(*) FROM upload_staging_objects "
                                f"WHERE session_id={sql_id(expiring['id'])}")
                if pending == "0":
                    break
                time.sleep(1)
            ensure(pending == "0", "Real scheduled cleanup did not clear expired staging ledger")
            stored_status = mysql(config, "SELECT status FROM upload_sessions "
                                  f"WHERE id={sql_id(expiring['id'])}")
            ensure(stored_status == "EXPIRED", "Scheduler did not persist terminal expiry")
            report["expiryFixtureSessionId"] = expiring["id"]
            passed("explicit_time_advance_fixture_uses_real_expiry_gate_and_scheduled_cleanup",
                   fixture="Only this run's own guarded session expires_at advanced; no API TTL changed")
        else:
            report["notTested"].append("24_hour_expiry_and_scheduled_cleanup_without_time_fixture")

        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["failure"] = str(error)
        raise
    finally:
        # Cancel only this script's still-OPEN sessions. Never delete generated assets/history.
        cleanup_errors = 0
        for identifier, account in owned_sessions:
            try:
                value = decoded(account.call("GET", "/upload-sessions/" + identifier))
                if value["status"] == "OPEN":
                    account.call("DELETE", "/upload-sessions/" + identifier, expected=(204,))
            except Exception:
                cleanup_errors += 1
        report["cleanupSessionFailures"] = cleanup_errors
        report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        for account in clients:
            account.close()
        print("Evidence: " + str(output.relative_to(ROOT) / "report.json"), flush=True)


if __name__ == "__main__":
    main()
