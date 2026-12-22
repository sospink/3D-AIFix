#!/usr/bin/env python3
"""Reset only RE:FORM business data after verifying a matching cold backup.

This is an explicit maintenance operation, never called by the application.
Schema migrations and external blockchain history are deliberately preserved.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts/ops"))
import backup  # noqa: E402


def deletion_order(connection, names):
    """Delete foreign-key children first without disabling referential checks."""
    dependencies = {name: set() for name in names}
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT TABLE_NAME, REFERENCED_TABLE_NAME "
            "FROM information_schema.KEY_COLUMN_USAGE "
            "WHERE TABLE_SCHEMA=%s AND REFERENCED_TABLE_NAME IS NOT NULL",
            (backup.DATABASE,),
        )
        for child, parent in cursor.fetchall():
            if child in dependencies and parent in dependencies and child != parent:
                dependencies[parent].add(child)
    result = []
    while dependencies:
        ready = sorted(name for name, children in dependencies.items() if not children)
        if not ready:
            raise backup.RecoveryError("Cyclic foreign keys require a reviewed reset plan.")
        result.extend(ready)
        for name in ready:
            del dependencies[name]
        for children in dependencies.values():
            children.difference_update(ready)
    return result


def reset(snapshot: Path, execute: bool):
    manifest = backup.verify_backup(snapshot)
    env = backup.config()
    backup.assert_api_stopped(env)
    connection = backup.database_connection(env)
    client = backup.s3_client(env)
    try:
        backup.assert_idle(connection)
        current = backup.table_state(connection)
        if current != manifest["tables"]:
            raise backup.RecoveryError("Database changed since backup; create a new cold backup.")
        objects = backup.inventory(client)
        if objects != backup.items_without_backup_fields(manifest["objects"]):
            raise backup.RecoveryError("Bucket changed since backup; create a new cold backup.")
        names = set(current) - {"flyway_schema_history"}
        order = deletion_order(connection, names)
        report = {
            "database": backup.DATABASE,
            "bucket": backup.BUCKET,
            "backup": str(snapshot),
            "tables": {name: current[name]["rows"] for name in order},
            "objects": len(objects),
            "externalBlockchainHistory": "PRESERVED",
            "executed": False,
        }
        if not execute:
            return report
        # Recheck immediately before the transaction, with all project writers stopped.
        backup.assert_api_stopped(env)
        connection.begin()
        try:
            with connection.cursor() as cursor:
                for name in order:
                    if not backup.IDENTIFIER.fullmatch(name):
                        raise backup.RecoveryError("Invalid database table identifier.")
                    cursor.execute(f"DELETE FROM `{name}`")
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        # Snapshot-backed keys only; never delete another bucket or unknown new object.
        for begin in range(0, len(objects), 1000):
            result = client.delete_objects(
                Bucket=backup.BUCKET,
                Delete={"Objects": [{"Key": item["key"]} for item in objects[begin:begin + 1000]],
                        "Quiet": True},
            )
            if result.get("Errors"):
                raise backup.RecoveryError("Some stored files were not removed; retain the backup.")
        after = backup.table_state(connection)
        if any(after[name]["rows"] for name in names) or backup.inventory(client):
            raise backup.RecoveryError("Reset verification failed; retain the backup.")
        if after["flyway_schema_history"] != current["flyway_schema_history"]:
            raise backup.RecoveryError("Migration history mismatch.")
        report["executed"] = True
        report["verifiedEmpty"] = True
        return report
    finally:
        connection.close()
        client.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup", type=Path)
    parser.add_argument("--execute", action="store_true")
    arguments = parser.parse_args()
    try:
        result = reset(arguments.backup, arguments.execute)
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except backup.RecoveryError as error:
        raise SystemExit(str(error)) from None


if __name__ == "__main__":
    main()
