#!/usr/bin/env python3
"""Remove only UUID-recorded disposable deployment validation data.

Run with cloud API and executors stopped. A signed-in user account, formal
asset, archive or chain record is never selected by this maintenance operation.
"""
import json
from pathlib import Path
import sys

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/presentation"))
import cleanup_p1 as cleanup  # noqa: E402


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: cleanup_validation.py /private/UUID-ledger.json")
    load_dotenv("/opt/reform-aifix/shared/.env.local", override=False)
    ledger = json.loads(Path(sys.argv[1]).read_text())
    require = cleanup.require
    require(ledger.get("source") == "REFORM_NATIVE_DEPLOYMENT_QA", "Unknown cleanup ledger")
    ids = ledger["resourceIds"]
    scope = {
        "projectIds": [cleanup.safe_uuid(ids["projectId"]), cleanup.safe_uuid(ledger["smokeProjectId"])],
        "assetIds": [cleanup.safe_uuid(value) for value in ids.get("assetIds", [ids["assetId"]])],
        "taskIds": [cleanup.safe_uuid(value) for value in ids.get("taskIds", [ids["taskId"]])]
                   + [cleanup.safe_uuid(ledger["smokeTaskId"])],
        "versionIds": [cleanup.safe_uuid(value) for value in ids["versionIds"]],
        "fileIds": [cleanup.safe_uuid(value) for value in ids["fileIds"]],
        "planIds": [],
        "uploadSessionIds": [cleanup.safe_uuid(value) for value in ids.get("uploadSessionIds", [])],
    }
    env = cleanup.backup.config()
    cleanup.backup.assert_api_stopped(env)
    connection, client = cleanup.backup.database_connection(env), cleanup.backup.s3_client(env)
    try:
        cleanup.backup.assert_idle(connection)
        selectors = cleanup.selectors_for(scope)
        tables, foreign = cleanup.schema(connection)
        for table, expected in (
            ("projects", scope["projectIds"]), ("assets", scope["assetIds"]),
            ("task_runs", scope["taskIds"]), ("asset_versions", scope["versionIds"]),
            ("asset_files", scope["fileIds"]),
            ("upload_sessions", scope["uploadSessionIds"]),
        ):
            cleanup.assert_ids(cleanup.selected(connection, table, selectors[table]), expected, table)
        projects = cleanup.selected(connection, "projects", selectors["projects"])
        require(all(row["name"] == "平台联通验证" if row["id"] == ledger["smokeProjectId"]
                    else row["name"].startswith("云端部署核查 ") for row in projects),
                "Project identity differs from the disposable workflow")
        for table in ("archives", "archive_blockchain_evidence"):
            require(not cleanup.selected(connection, table, cleanup.combine(
                cleanup.condition("project_id", scope["projectIds"]),
                cleanup.condition("asset_id", scope["assetIds"]))),
                "An archive or chain record exists; automatic QA cleanup refused")
        require(not cleanup.selected(connection, "repair_plans", selectors["repair_plans"]),
                "Unexpected AI planning occurred")
        counts = {table: len(cleanup.selected(connection, table, selector))
                  for table, selector in selectors.items()}
        order = cleanup.foreign_key_order(connection, foreign, selectors, counts)
        keys = cleanup.objects_for_scope(connection, selectors)
        protected = cleanup.row_fingerprints(connection, tables, selectors)
        inventory = cleanup.backup.inventory(client)
        retained_objects = [item for item in inventory if item["key"] not in keys]
        connection.begin()
        try:
            with connection.cursor() as cursor:
                for table in order:
                    expression, parameters = selectors[table]
                    cursor.execute(f"DELETE FROM `{table}` WHERE {expression}", parameters)
                    require(cursor.rowcount == counts[table], "QA rows changed")
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        for key in keys:
            client.delete_object(Bucket=cleanup.backup.BUCKET, Key=key)
        require(cleanup.row_fingerprints(connection, tables, {}) == protected,
                "Unrelated database rows changed")
        require(cleanup.backup.inventory(client) == retained_objects, "Unrelated stored objects changed")
        require(not any(cleanup.backup.relations(connection, tables).values()), "Broken database relations")
        report = {"status": "PASS", "scope": scope, "deletedRows": counts,
                  "deletedObjects": len(keys), "outsideScopeFingerprintsUnchanged": True}
        cleanup.save(Path("/opt/reform-aifix/shared/deployment-cleanup.json"), report)
        print(json.dumps({"status": "PASS", "deletedProjects": len(scope["projectIds"]),
                          "deletedAssets": len(scope["assetIds"]), "deletedObjects": len(keys),
                          "outsideScopeFingerprintsUnchanged": True}))
    finally:
        connection.close()
        client.close()


if __name__ == "__main__":
    main()
