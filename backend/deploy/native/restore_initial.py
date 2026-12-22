#!/usr/bin/env python3
"""Restore a verified cold snapshot only into an empty project database/bucket.

This command is intentionally separate from incremental code deployment. A
nonempty destination is a hard stop, never a request to overwrite cloud data.
"""
import contextlib
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/ops"))
import backup  # noqa: E402


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: restore_initial.py /absolute/verified/snapshot")
    load_dotenv("/opt/reform-aifix/shared/.env.local", override=False)
    snapshot = Path(sys.argv[1]).resolve()
    manifest = backup.verify_backup(snapshot)
    env = backup.config()
    connection, client = backup.database_connection(env), backup.s3_client(env)
    try:
        if backup.table_state(connection) or backup.inventory(client):
            raise SystemExit("Destination is not empty; refusing data overwrite")
        sql_path = backup.safe_file(snapshot, manifest["sql"]["path"])
        command = [
            "mysql", "--no-defaults", "--protocol=TCP",
            "--host=" + env["DB_HOST"], "--port=" + env["DB_PORT"],
            "--user=" + env["DB_USERNAME"], "--default-character-set=utf8mb4",
            backup.DATABASE,
        ]
        with sql_path.open("rb") as source:
            result = subprocess.run(command, stdin=source, capture_output=True,
                                    env={**os.environ, "MYSQL_PWD": env["DB_PASSWORD"]})
        if result.returncode:
            diagnostic = Path("/opt/reform-aifix/shared/restore-sql-error.log")
            descriptor = os.open(diagnostic, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(descriptor, "wb") as output:
                output.write(result.stderr)
            raise SystemExit("SQL import failed; retain snapshot and inspect privately")
        for item in manifest["objects"]:
            path = backup.safe_file(snapshot, item["path"])
            with path.open("rb") as body:
                client.put_object(Bucket=backup.BUCKET, Key=item["key"], Body=body,
                                  ContentType=item.get("contentType", "application/octet-stream"),
                                  Metadata=item.get("metadata", {}))
        connection.close()
        connection = backup.database_connection(env)
        state = backup.table_state(connection)
        if state != manifest["tables"] or backup.relations(connection, state) != manifest["relations"]:
            raise SystemExit("Restored database fingerprints or relations differ")
        for item in manifest["objects"]:
            response = client.get_object(Bucket=backup.BUCKET, Key=item["key"])
            digest, size = hashlib.sha256(), 0
            with contextlib.closing(response["Body"]) as body:
                for chunk in iter(lambda: body.read(1024 * 1024), b""):
                    size += len(chunk)
                    digest.update(chunk)
            if size != item["byteSize"] or digest.hexdigest() != item["sha256"]:
                raise SystemExit("Restored object bytes differ")
        # Browser sessions and local worker liveness are not portable identity
        # grants. Clear only these transient tables after exact import validation.
        with connection.cursor() as cursor:
            cursor.execute("DELETE FROM SPRING_SESSION_ATTRIBUTES")
            cursor.execute("DELETE FROM SPRING_SESSION")
            cursor.execute("DELETE FROM worker_nodes")
        connection.commit()
        report = {
            "status": "PASS", "database": backup.DATABASE, "bucket": backup.BUCKET,
            "sourceTables": len(state), "objectsVerified": len(manifest["objects"]),
            "exactDatabaseFingerprintsMatchedBeforeTransientReset": True,
            "sessionsAndLocalWorkerPresenceReset": True,
            "otherServerProjectsChanged": False,
        }
        target = Path("/opt/reform-aifix/shared/initial-restore.json")
        descriptor = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, "w") as output:
            json.dump(report, output, ensure_ascii=False, indent=2)
        print(json.dumps(report))
    finally:
        connection.close()
        client.close()


if __name__ == "__main__":
    main()
