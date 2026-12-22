#!/usr/bin/env python3
"""Read-only verification after the recorded P1 test cleanup.

Retains the original failed cleanup report. The old outside-scope predicate
omitted nullable task_id rows; validate the entire remaining asset_files table
against the cold backup instead of treating that incomplete count as truth.
"""
import contextlib
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts/presentation"))
import cleanup_p1 as cleanup  # noqa: E402


def main():
    evidence = ROOT / ".run/p1-20261207"
    previous = json.loads((evidence / "cleanup-result.json").read_text())
    cleanup.require(previous.get("databaseCommitted"), "No recorded cleanup transaction")
    plan = previous["plan"]
    snapshot = Path(json.loads((evidence / "pre-migration-backup.json").read_text())["path"])
    manifest = cleanup.backup.verify_backup(snapshot)
    env = cleanup.backup.config()
    cleanup.backup.assert_api_stopped(env)
    connection = cleanup.backup.database_connection(env)
    client = cleanup.backup.s3_client(env)
    try:
        cleanup.backup.assert_idle(connection)
        tables, _ = cleanup.schema(connection)
        actual = cleanup.row_fingerprints(connection, tables, {})
        differences = []
        for table, expected in plan["protectedDatabase"].items():
            if table != "asset_files" and actual.get(table) != expected:
                differences.append(table)
        cleanup.require(not differences, "Unrelated table changed: " + ",".join(differences))
        state = cleanup.backup.table_state(connection)
        cleanup.require(state["asset_files"] == manifest["tables"]["asset_files"],
                        "Formal file rows differ from the full cold backup")
        cleanup.require(
            cleanup.digest(cleanup.backup.inventory(client)) == plan["protectedObjectsDigest"],
            "Range-external object inventory changed")
        checked = 0
        for item in manifest["objects"]:
            response = client.get_object(Bucket=cleanup.backup.BUCKET, Key=item["key"])
            digest = hashlib.sha256()
            size = 0
            with contextlib.closing(response["Body"]) as body:
                for chunk in iter(lambda: body.read(1024 * 1024), b""):
                    digest.update(chunk)
                    size += len(chunk)
            cleanup.require(digest.hexdigest() == item["sha256"] and size == item["byteSize"],
                            "Formal object bytes changed")
            checked += 1
        for relative, digest in plan["traces"]["protectedFiles"].items():
            path = ROOT / relative
            cleanup.require(path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == digest,
                            "Formal native history changed")
        for relative in plan["traces"]["sessions"] + plan["traces"]["metadata"]:
            cleanup.require(not (ROOT / relative).exists(), "QA native history remains")
        frozen = json.loads((evidence / "baseline-manifests.json").read_text())
        archives = cleanup.query(connection, "SELECT id,manifest_json FROM archives")
        cleanup.require({row["id"] for row in archives} == set(frozen), "Archive set changed")
        for row in archives:
            digest = hashlib.sha256(row["manifest_json"].encode()).hexdigest()
            cleanup.require(digest == frozen[row["id"]]["manifestSha256"],
                            "Frozen archive manifest bytes changed")
        cleanup.require(not any(cleanup.backup.relations(connection, state).values()),
                        "Database relation check failed")
        counts = {table: state[table]["rows"] for table in (
            "app_users", "projects", "assets", "asset_versions", "repair_plans",
            "task_runs", "archives", "asset_files", "asset_working_actions")}
        cleanup.require(counts == {
            "app_users": 5, "projects": 1, "assets": 3, "asset_versions": 9,
            "repair_plans": 3, "task_runs": 9, "archives": 3, "asset_files": 24,
            "asset_working_actions": 0,
        }, "Formal data inventory differs")
        result = {
            "status": "PASS", "readOnly": True,
            "originalCleanupReportPreserved": True,
            "priorVerificationFailure": "NULL_OUTSIDE_SCOPE_PREDICATE_OMITTED_THREE_SOURCE_FILES",
            "fullFormalFileTableMatchesColdBackup": True,
            "otherProtectedTableFingerprintsUnchanged": True,
            "frozenArchiveManifestHashesUnchanged": True,
            "protectedNativeHistoryUnchanged": True,
            "qaObjectsAndTracesRemoved": True,
            "checkedOriginalObjectHashes": checked, "counts": counts,
        }
        cleanup.save(evidence / "preservation-verification.json", result)
        report_path = evidence / "report.json"
        report = json.loads(report_path.read_text())
        report.update(cleaned=True, cleanupResult=".run/p1-20261207/preservation-verification.json")
        cleanup.save(report_path, report)
        print(json.dumps(result, ensure_ascii=False, indent=2))
    finally:
        connection.close()
        client.close()


if __name__ == "__main__":
    main()
