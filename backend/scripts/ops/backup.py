#!/usr/bin/env python3
"""Cold backup and recovery rehearsal; deliberately has no arbitrary-target restore command."""
from __future__ import annotations

import argparse
import contextlib
from datetime import date, datetime, timezone
from decimal import Decimal
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import secrets
import shutil
import socket
import stat
import subprocess
import sys
import time
from urllib.parse import urlparse
import uuid

BACKEND = Path(__file__).resolve().parents[2]
ROOT = BACKEND.parent if (BACKEND.parent / "pnpm-workspace.yaml").is_file() and (
    BACKEND.parent / "product/web/package.json"
).is_file() else BACKEND
DATABASE = "reform_aifix"
BUCKET = "reform-aifix"
LABEL = "com.reform.aifix.recovery"
CHUNK = 1024 * 1024
MAX_OBJECTS = 100_000
MAX_TOTAL_BYTES = 20 * 1024**3
MANIFEST_MAX_BYTES = 64 * 1024**2
IDENTIFIER = re.compile(r"^[A-Za-z0-9_]+$")
SHA = re.compile(r"^[0-9a-f]{64}$")
MYSQL_RECOVERY_IMAGES = {
    "aarch64": "mysql@sha256:213bbfaf699693a40a20a12bb4342d2589a15a3dc7153db698eaed252a92458e",
    "arm64": "mysql@sha256:213bbfaf699693a40a20a12bb4342d2589a15a3dc7153db698eaed252a92458e",
    "x86_64": "mysql@sha256:62fb722c78b24245ddff1796a0fcee4a49cc5b87e0aaaf20c92d1da9e0a2497b",
    "amd64": "mysql@sha256:62fb722c78b24245ddff1796a0fcee4a49cc5b87e0aaaf20c92d1da9e0a2497b",
}


class RecoveryError(Exception):
    """Safe user-facing error; never include credentials or subprocess stderr."""


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def private_directory(path: Path, *, new=False):
    if path.is_symlink():
        raise RecoveryError("Private output directory must not be a symbolic link.")
    if path.exists() and (
        not path.is_dir() or path.stat().st_uid != os.getuid()
        or stat.S_IMODE(path.stat().st_mode) != 0o700
    ):
        raise RecoveryError("Use a new directory or an owned private directory with mode 0700.")
    path.mkdir(mode=0o700, parents=True, exist_ok=not new)
    path.chmod(0o700)
    return path


def private_write(path: Path, value: bytes):
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "wb") as output:
        output.write(value)


def hash_file(path: Path):
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(CHUNK), b""):
            size += len(chunk)
            digest.update(chunk)
    return size, digest.hexdigest()


def safe_file(root: Path, relative: str):
    if not isinstance(relative, str) or not relative or "\\" in relative:
        raise RecoveryError("Backup contains an invalid file path.")
    name = PurePosixPath(relative)
    if name.is_absolute() or any(part in ("", ".", "..") for part in relative.split("/")):
        raise RecoveryError("Backup contains an unsafe file path.")
    result = root.joinpath(*name.parts)
    current = root
    for part in name.parts:
        current = current / part
        if current.is_symlink():
            raise RecoveryError("Backup may not contain symbolic links.")
    if not result.is_file() or not stat.S_ISREG(result.stat().st_mode):
        raise RecoveryError("Backup file is missing or is not a regular file.")
    if not result.resolve().is_relative_to(root.resolve()):
        raise RecoveryError("Backup file escaped its directory.")
    return result


def config():
    sys.path.insert(0, str(BACKEND / "scripts"))
    from dev import environment

    env = environment(ROOT)
    if env.get("DB_NAME", DATABASE) != DATABASE or env.get("S3_BUCKET", BUCKET) != BUCKET:
        raise RecoveryError("This tool is restricted to the RE:FORM database and bucket.")
    for key in ("DB_USERNAME", "DB_PASSWORD", "S3_ACCESS_KEY", "S3_SECRET_KEY"):
        if not env.get(key):
            raise RecoveryError(f"Missing required private configuration: {key}.")
    return env


def database_connection(env):
    import pymysql

    return pymysql.connect(
        host=env.get("DB_HOST", "127.0.0.1"),
        port=int(env.get("DB_PORT", "3306")),
        user=env["DB_USERNAME"],
        password=env["DB_PASSWORD"],
        database=DATABASE,
        charset="utf8mb4",
        connect_timeout=5,
        read_timeout=120,
        write_timeout=120,
        autocommit=True,
        init_command="SET time_zone = '+00:00'",
    )


def s3_client(env):
    import boto3
    from botocore.config import Config

    return boto3.client(
        "s3",
        endpoint_url=env.get("S3_ENDPOINT", "http://127.0.0.1:9000"),
        aws_access_key_id=env["S3_ACCESS_KEY"],
        aws_secret_access_key=env["S3_SECRET_KEY"],
        region_name=env.get("S3_REGION", "us-east-1"),
        config=Config(
            s3={"addressing_style": "path"}, connect_timeout=5, read_timeout=120,
            retries={"max_attempts": 2, "mode": "standard"},
        ),
    )


def assert_api_stopped(env):
    value = env.get("WORKER_API_URL", "http://127.0.0.1:8080")
    url = urlparse(value)
    if url.scheme not in ("http", "https") or not url.hostname or url.username or url.password:
        raise RecoveryError("API URL is not a valid credential-free HTTP address.")
    port = url.port or (443 if url.scheme == "https" else 80)
    try:
        connection = socket.create_connection((url.hostname, port), timeout=2)
    except ConnectionRefusedError:
        return
    except OSError as error:
        raise RecoveryError("API availability could not be established; refusing backup.") from error
    else:
        connection.close()
        raise RecoveryError("API is still reachable. Stop this project's API before cold backup.")


def scalar(value):
    if isinstance(value, bytes):
        return {"bytes": value.hex()}
    if isinstance(value, (datetime, date)):
        return {"iso": value.isoformat()}
    if isinstance(value, Decimal):
        return {"decimal": str(value)}
    return value


def table_state(connection):
    """Order-independent row fingerprints are compared after restore, never raw rows."""
    import pymysql

    with connection.cursor() as cursor:
        cursor.execute("SELECT DATABASE()")
        if cursor.fetchone()[0] != DATABASE:
            raise RecoveryError("Database scope mismatch.")
        cursor.execute(
            "SELECT TABLE_NAME FROM information_schema.TABLES "
            "WHERE TABLE_SCHEMA=%s AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME",
            (DATABASE,),
        )
        tables = [row[0] for row in cursor.fetchall()]
    result = {}
    for table in tables:
        if not IDENTIFIER.fullmatch(table):
            raise RecoveryError("Unsupported table identifier in this database.")
        count, xor, total = 0, 0, 0
        with connection.cursor(pymysql.cursors.SSCursor) as cursor:
            cursor.execute(f"SELECT * FROM `{table}`")
            columns = [item[0] for item in cursor.description]
            for row in cursor:
                number = int.from_bytes(
                    hashlib.sha256(canonical([scalar(item) for item in row]).encode()).digest(),
                    "big",
                )
                count += 1
                xor ^= number
                total = (total + number) % (1 << 256)
        result[table] = {
            "rows": count, "columns": columns,
            "rowDigestXor": f"{xor:064x}", "rowDigestSum": f"{total:064x}",
        }
    return result


RELATIONS = {
    "exhibit_source": ("exhibit_versions", "archives",
        "SELECT COUNT(*) FROM exhibit_versions v LEFT JOIN archives a ON a.id=v.archive_id "
        "WHERE a.id IS NULL OR a.project_id<>v.project_id OR a.version_id<>v.source_version_id"),
    "exhibit_published_head": ("exhibit_heads", "exhibit_versions",
        "SELECT COUNT(*) FROM exhibit_heads h LEFT JOIN exhibit_versions v ON v.id=h.current_id "
        "WHERE h.current_id IS NOT NULL AND (v.id IS NULL OR v.archive_id<>h.archive_id OR v.status<>'PUBLISHED')"),
    "exhibit_file_origin": ("exhibit_files", "exhibit_versions",
        "SELECT COUNT(*) FROM exhibit_files f LEFT JOIN exhibit_versions v ON f.original_exhibit_id=v.id "
        "WHERE v.id IS NULL OR f.archive_id<>v.archive_id"),
    "exhibit_selected_files": ("exhibit_versions", "exhibit_files",
        "SELECT COUNT(*) FROM exhibit_versions v LEFT JOIN exhibit_files m ON m.id=v.model_file_id "
        "LEFT JOIN exhibit_files c ON c.id=v.cover_file_id LEFT JOIN exhibit_files r ON r.id=v.reference_file_id "
        "WHERE (v.model_file_id IS NOT NULL AND (m.id IS NULL OR m.archive_id<>v.archive_id OR m.kind<>'MODEL')) "
        "OR (v.cover_file_id IS NOT NULL AND (c.id IS NULL OR c.archive_id<>v.archive_id OR c.kind<>'COVER')) "
        "OR (v.reference_file_id IS NOT NULL AND (r.id IS NULL OR r.archive_id<>v.archive_id OR r.kind<>'REFERENCE'))"),
    "exhibit_generation_scope": ("exhibit_generation_stages", "exhibit_versions",
        "SELECT COUNT(*) FROM exhibit_generation_stages s LEFT JOIN exhibit_versions v ON v.id=s.version_id "
        "WHERE v.id IS NULL OR v.project_id<>s.project_id OR v.created_by<>s.actor"),
    "assets_project": ("assets", "projects",
        "SELECT COUNT(*) FROM assets a LEFT JOIN projects p ON p.id=a.project_id WHERE p.id IS NULL"),
    "versions_asset": ("asset_versions", "assets",
        "SELECT COUNT(*) FROM asset_versions v LEFT JOIN assets a ON a.id=v.asset_id WHERE a.id IS NULL"),
    "files_version": ("asset_files", "asset_versions",
        "SELECT COUNT(*) FROM asset_files f LEFT JOIN asset_versions v ON v.id=f.version_id "
        "WHERE v.id IS NULL OR v.asset_id<>f.asset_id"),
    "plans_input": ("repair_plans", "asset_versions",
        "SELECT COUNT(*) FROM repair_plans p LEFT JOIN asset_versions v ON v.id=p.input_version_id "
        "WHERE v.id IS NULL OR v.asset_id<>p.asset_id"),
    "archives_candidate": ("archives", "asset_versions",
        "SELECT COUNT(*) FROM archives r LEFT JOIN asset_versions v ON v.id=r.version_id "
        "WHERE v.id IS NULL OR v.asset_id<>r.asset_id"),
    "archives_decision": ("archives", "review_decisions",
        "SELECT COUNT(*) FROM archives r LEFT JOIN review_decisions d ON d.id=r.decision_id "
        "WHERE d.id IS NULL OR d.asset_id<>r.asset_id OR d.version_id<>r.version_id"),
    "evidence_archive": ("archive_blockchain_evidence", "archives",
        "SELECT COUNT(*) FROM archive_blockchain_evidence e LEFT JOIN archives r "
        "ON r.id=e.archive_id WHERE r.id IS NULL OR r.project_id<>e.project_id "
        "OR r.asset_id<>e.asset_id"),
    "references_version": ("asset_references", "asset_versions",
        "SELECT COUNT(*) FROM asset_references r LEFT JOIN asset_versions v "
        "ON v.id=r.asset_version_id WHERE v.id IS NULL OR v.asset_id<>r.asset_id"),
    "upload_chunks_session": ("upload_session_chunks", "upload_sessions",
        "SELECT COUNT(*) FROM upload_session_chunks c LEFT JOIN upload_sessions s "
        "ON s.id=c.session_id WHERE s.id IS NULL"),
    "download_policy_project": ("project_download_policies", "projects",
        "SELECT COUNT(*) FROM project_download_policies d LEFT JOIN projects p "
        "ON p.id=d.project_id WHERE p.id IS NULL"),
    "vision_asset_project": ("vision_requests", "assets",
        "SELECT COUNT(*) FROM vision_requests r LEFT JOIN assets a ON a.id=r.asset_id "
        "WHERE a.id IS NULL OR a.project_id<>r.project_id"),
    "vision_input_version": ("vision_requests", "asset_versions",
        "SELECT COUNT(*) FROM vision_requests r LEFT JOIN asset_versions v ON v.id=r.asset_version_id "
        "WHERE v.id IS NULL OR v.asset_id<>r.asset_id"),
    "vision_source_reference": ("vision_requests", "asset_references",
        "SELECT COUNT(*) FROM vision_requests r LEFT JOIN asset_references f ON f.id=r.reference_id "
        "WHERE f.id IS NULL OR f.asset_id<>r.asset_id OR f.asset_version_id<>r.asset_version_id "
        "OR f.reference_kind<>'IMAGE' OR f.sha256 IS NULL OR f.sha256<>r.source_sha256"),
    "vision_task": ("vision_requests", "task_runs",
        "SELECT COUNT(*) FROM vision_requests r LEFT JOIN task_runs t ON t.id=r.task_id "
        "WHERE t.id IS NULL OR t.task_type<>'REFERENCE_VISION' OR t.asset_id IS NULL OR t.asset_id<>r.asset_id "
        "OR t.input_version_id IS NULL OR t.project_id IS NULL "
        "OR t.input_version_id<>r.asset_version_id OR t.project_id<>r.project_id "
        "OR t.owner_username<>r.requested_by"),
    "vision_applied_note": ("vision_requests", "asset_references",
        "SELECT COUNT(*) FROM vision_requests r LEFT JOIN asset_references f ON f.id=r.applied_reference_id "
        "WHERE r.applied_reference_id IS NOT NULL AND (f.id IS NULL OR f.reference_kind<>'NOTE' "
        "OR f.asset_id<>r.asset_id OR f.asset_version_id<>r.asset_version_id)"),
    "working_action_asset": ("asset_working_actions", "assets",
        "SELECT COUNT(*) FROM asset_working_actions w LEFT JOIN assets a ON a.id=w.asset_id "
        "WHERE a.id IS NULL"),
    "working_action_versions": ("asset_working_actions", "asset_versions",
        "SELECT COUNT(*) FROM asset_working_actions w "
        "LEFT JOIN asset_versions s ON s.id=w.source_version_id "
        "LEFT JOIN asset_versions v ON v.id=w.version_id "
        "WHERE s.id IS NULL OR v.id IS NULL OR s.asset_id<>w.asset_id OR v.asset_id<>w.asset_id"),
    "working_action_task": ("asset_working_actions", "task_runs",
        "SELECT COUNT(*) FROM asset_working_actions w LEFT JOIN task_runs t ON t.id=w.task_id "
        "WHERE t.id IS NULL OR t.task_type<>'ANALYZE_MODEL' OR t.asset_id IS NULL "
        "OR t.asset_id<>w.asset_id OR t.input_version_id IS NULL "
        "OR t.input_version_id<>w.version_id OR t.owner_username<>w.actor"),
    "feedback_task": ("repair_feedback_actions", "task_runs",
        "SELECT COUNT(*) FROM repair_feedback_actions f "
        "LEFT JOIN task_runs t ON t.id=f.task_id LEFT JOIN task_runs p ON p.id=f.parent_task_id "
        "LEFT JOIN task_runs r ON r.id=f.root_task_id "
        "WHERE t.id IS NULL OR p.id IS NULL OR r.id IS NULL "
        "OR t.task_type<>'AGENT_PLAN' OR p.task_type<>'REPAIR_MODEL' OR r.task_type<>'REPAIR_MODEL' "
        "OR t.asset_id IS NULL OR p.asset_id IS NULL OR r.asset_id IS NULL "
        "OR t.asset_id<>f.asset_id OR p.asset_id<>f.asset_id OR r.asset_id<>f.asset_id "
        "OR t.input_version_id IS NULL OR p.input_version_id IS NULL OR r.input_version_id IS NULL "
        "OR t.input_version_id<>p.input_version_id OR t.input_version_id<>r.input_version_id "
        "OR t.owner_username<>f.actor OR f.round_number<1 OR f.round_number>2"),
    "feedback_plan": ("repair_feedback_actions", "repair_plans",
        "SELECT COUNT(*) FROM repair_feedback_actions f LEFT JOIN repair_plans p ON p.id=f.plan_id "
        "WHERE p.id IS NULL OR p.asset_id<>f.asset_id OR p.task_id<>f.task_id"),
}


def relations(connection, state):
    result = {}
    with connection.cursor() as cursor:
        for name, (first, second, query) in RELATIONS.items():
            if first in state and second in state:
                cursor.execute(query)
                result[name] = int(cursor.fetchone()[0])
    return result


def assert_idle(connection):
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT COUNT(*) FROM task_runs WHERE status IN ('QUEUED','RUNNING','CANCEL_REQUESTED')"
        )
        if cursor.fetchone()[0]:
            raise RecoveryError("Active tasks remain. Wait for completion or cancel them first.")
        cursor.execute(
            "SELECT COUNT(*) FROM information_schema.TABLES "
            "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='exhibit_generation_stages'"
        )
        if cursor.fetchone()[0]:
            cursor.execute(
                "SELECT COUNT(*) FROM exhibit_generation_stages WHERE status IN "
                "('QUEUED','CHECKING','PREPARING','SUBMITTING','POLLING','TRANSFERRING','MERGING')"
            )
            if cursor.fetchone()[0]:
                raise RecoveryError("Active exhibition stages remain. Wait for completion or cancel them first.")


def object_references(connection, state):
    rows = []
    with connection.cursor() as cursor:
        if (isinstance(state, dict) and
                "motion_object_key" in state.get("exhibit_generation_stages", {}).get("columns", [])):
            cursor.execute(
                "SELECT motion_object_key,motion_byte_size,motion_sha256 FROM exhibit_generation_stages "
                "WHERE motion_object_key IS NOT NULL"
            )
            rows.extend(cursor.fetchall())
        if "exhibit_files" in state:
            cursor.execute("SELECT object_key,byte_size,sha256 FROM exhibit_files")
            rows.extend(cursor.fetchall())
        if "asset_files" in state:
            cursor.execute("SELECT object_key,byte_size,sha256 FROM asset_files WHERE published=true")
            rows.extend(cursor.fetchall())
        if "asset_references" in state:
            cursor.execute(
                "SELECT object_key,byte_size,sha256 FROM asset_references WHERE object_key IS NOT NULL"
            )
            rows.extend(cursor.fetchall())
    unique = {}
    for key, size, digest in rows:
        value = {"key": key, "byteSize": size, "sha256": digest}
        previous = unique.setdefault(key, value)
        if value != previous:
            raise RecoveryError("Database has conflicting metadata for an object.")
    return sorted(unique.values(), key=lambda row: row["key"])


def assert_references_present(references, objects):
    indexed = {item["key"]: item for item in objects}
    for reference in references:
        if not isinstance(reference, dict) or not isinstance(reference.get("key"), str) \
                or not isinstance(reference.get("sha256"), str) \
                or not SHA.fullmatch(reference["sha256"]):
            raise RecoveryError("Backup has invalid database/object linkage evidence.")
        checked_size(reference.get("byteSize"))
        candidate = indexed.get(reference["key"])
        if candidate is None or any(
            candidate[key] != reference[key] for key in ("byteSize", "sha256")
        ):
            raise RecoveryError("A database-referenced model or image is missing or corrupt.")


def inventory(client):
    objects = []
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=BUCKET):
        for item in page.get("Contents", []):
            objects.append({
                "key": item["Key"], "byteSize": item["Size"],
                "etag": item.get("ETag", ""), "lastModified": item["LastModified"].isoformat(),
            })
            if len(objects) > MAX_OBJECTS:
                raise RecoveryError("Bucket exceeds the configured object-count backup limit.")
    objects.sort(key=lambda row: row["key"])
    if sum(item["byteSize"] for item in objects) > MAX_TOTAL_BYTES:
        raise RecoveryError("Bucket exceeds the configured total-size backup limit.")
    return objects


def run(command, *, env=None, stdin=None, stdout=None, timeout=300, allowed_returncodes=(0,)):
    try:
        result = subprocess.run(
            command, env=env, stdin=stdin, stdout=stdout or subprocess.PIPE,
            stderr=subprocess.PIPE, timeout=timeout, check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise RecoveryError("An operational command could not finish; inspect prerequisites.") from error
    if result.returncode not in allowed_returncodes:
        raise RecoveryError(f"Operational command failed with exit code {result.returncode}.")
    return result.stdout


def create_backup(output: Path, *, quiesced: bool, env=None):
    if not quiesced:
        raise RecoveryError("Cold backup requires the explicit --quiesced assertion.")
    env = env or config()
    assert_api_stopped(env)
    connection = database_connection(env)
    client = None
    target = None
    try:
        assert_idle(connection)
        client = s3_client(env)
        if client.get_bucket_versioning(Bucket=BUCKET).get("Status") in ("Enabled", "Suspended"):
            raise RecoveryError("Versioned buckets require a version-history backup, which is not supported.")
        before = table_state(connection)
        relation_state = relations(connection, before)
        references = object_references(connection, before)
        items = inventory(client)
        output = private_directory(output)
        target = private_directory(
            output / ("backup-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
                      + "-" + uuid.uuid4().hex[:8]), new=True,
        )
        private_directory(target / "objects", new=True)
        executable = shutil.which("mysqldump")
        if not executable:
            raise RecoveryError("mysqldump is not installed or not on PATH.")
        sql = target / "database.sql"
        descriptor = os.open(sql, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        child_env = {**os.environ, "MYSQL_PWD": env["DB_PASSWORD"]}
        command = [
            executable, "--no-defaults", "--no-login-paths",
            "--protocol=TCP", "--host=" + env.get("DB_HOST", "127.0.0.1"),
            "--port=" + env.get("DB_PORT", "3306"), "--user=" + env["DB_USERNAME"],
            "--single-transaction", "--skip-lock-tables", "--no-tablespaces",
            "--set-gtid-purged=OFF", "--column-statistics=0", "--hex-blob",
            "--default-character-set=utf8mb4", "--skip-comments", DATABASE,
        ]
        with os.fdopen(descriptor, "wb") as stream:
            run(command, env=child_env, stdout=stream, timeout=600)
        for number, item in enumerate(items):
            path = f"objects/{number:08d}.bin"
            data = client.get_object(Bucket=BUCKET, Key=item["key"])
            item["path"] = path
            item["contentType"] = data.get("ContentType", "application/octet-stream")
            item["metadata"] = data.get("Metadata", {})
            descriptor = os.open(target / path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            digest, length = hashlib.sha256(), 0
            with contextlib.closing(data["Body"]), os.fdopen(descriptor, "wb") as stream:
                for chunk in iter(lambda: data["Body"].read(CHUNK), b""):
                    length += len(chunk)
                    if length > item["byteSize"]:
                        raise RecoveryError("Source object changed during backup.")
                    digest.update(chunk)
                    stream.write(chunk)
            if length != item["byteSize"]:
                raise RecoveryError("Source object size changed during backup.")
            item["sha256"] = digest.hexdigest()
        assert_api_stopped(env)
        assert_idle(connection)
        if before != table_state(connection) or items_without_backup_fields(items) != inventory(client):
            raise RecoveryError("Source state changed during cold backup; output is incomplete.")
        assert_references_present(references, items)
        size, digest = hash_file(sql)
        manifest = {
            "schemaVersion": 1, "kind": "REFORM_COLD_BACKUP", "createdAt": utc_now(),
            "database": DATABASE, "bucket": BUCKET, "quiesced": True,
            "sql": {"path": "database.sql", "byteSize": size, "sha256": digest},
            "tables": before, "relations": relation_state, "objects": items,
            "referencedObjects": references,
            "objectCount": len(items), "objectBytes": sum(item["byteSize"] for item in items),
            "containsCredentialsFile": False,
        }
        payload = (canonical(manifest) + "\n").encode()
        private_write(target / "manifest.json", payload)
        private_write(target / "manifest.sha256", (hashlib.sha256(payload).hexdigest() + "\n").encode())
        verify_backup(target)
        return {"status": "PASS", "path": str(target), "tables": len(before),
                "objects": len(items), "objectBytes": manifest["objectBytes"],
                "manifestSha256": hashlib.sha256(payload).hexdigest()}
    except Exception:
        if target is not None:
            private_write(target / "INCOMPLETE", b"Cold backup failed; not restorable.\n")
        raise
    finally:
        connection.close()
        if client is not None:
            client.close()


def items_without_backup_fields(items):
    return [{key: item[key] for key in ("key", "byteSize", "etag", "lastModified")}
            for item in items]


def checked_size(value):
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise RecoveryError("Backup contains an invalid byte size.")
    return value


def verify_backup(root: Path):
    if root.is_symlink() or not root.is_dir():
        raise RecoveryError("Only backup directories are accepted; archives are not extracted.")
    if (root / "INCOMPLETE").exists():
        raise RecoveryError("This backup is marked incomplete.")
    manifest_path = safe_file(root, "manifest.json")
    if manifest_path.stat().st_size > MANIFEST_MAX_BYTES:
        raise RecoveryError("Backup manifest exceeds its size limit.")
    payload = manifest_path.read_bytes()
    seal = safe_file(root, "manifest.sha256").read_text().strip()
    if not SHA.fullmatch(seal) or hashlib.sha256(payload).hexdigest() != seal:
        raise RecoveryError("Backup manifest checksum does not match.")
    try:
        manifest = json.loads(payload)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise RecoveryError("Backup manifest is not valid JSON.") from error
    if not isinstance(manifest, dict) or type(manifest.get("schemaVersion")) is not int \
            or manifest.get("schemaVersion") != 1 \
            or manifest.get("kind") != "REFORM_COLD_BACKUP" \
            or manifest.get("database") != DATABASE or manifest.get("bucket") != BUCKET \
            or manifest.get("quiesced") is not True \
            or manifest.get("containsCredentialsFile") is not False:
        raise RecoveryError("Backup type or project scope is invalid.")
    objects = manifest.get("objects")
    if not isinstance(objects, list) or len(objects) > MAX_OBJECTS:
        raise RecoveryError("Invalid backup object inventory.")
    entries = [manifest.get("sql"), *objects]
    paths, keys, total = {"manifest.json", "manifest.sha256"}, set(), 0
    for index, item in enumerate(entries):
        if not isinstance(item, dict):
            raise RecoveryError("Invalid backup file entry.")
        path, expected = item.get("path"), item.get("sha256")
        if not isinstance(path, str):
            raise RecoveryError("Backup contains an invalid file path.")
        if path in paths:
            raise RecoveryError("Backup contains duplicate file paths.")
        if not isinstance(expected, str) or not SHA.fullmatch(expected):
            raise RecoveryError("Backup file checksum is invalid.")
        if checked_size(item.get("byteSize")) > MAX_TOTAL_BYTES:
            raise RecoveryError("Backup file exceeds its size limit.")
        size, digest = hash_file(safe_file(root, path))
        if size != item["byteSize"] or digest != expected:
            raise RecoveryError("Backup file size or SHA-256 does not match.")
        paths.add(path)
        if index:
            key = item.get("key")
            if not isinstance(key, str) or not key or key in keys or len(key.encode()) > 1024:
                raise RecoveryError("Backup has an invalid or duplicate object key.")
            keys.add(key)
            total += size
    if total > MAX_TOTAL_BYTES or manifest.get("objectCount") != len(objects) \
            or manifest.get("objectBytes") != total:
        raise RecoveryError("Backup inventory totals do not match.")
    actual = set()
    for path in root.rglob("*"):
        if path.is_symlink():
            raise RecoveryError("Backup may not contain symbolic links.")
        if path.is_file():
            actual.add(path.relative_to(root).as_posix())
    if actual != paths:
        raise RecoveryError("Backup contains missing or unlisted files.")
    if not isinstance(manifest.get("tables"), dict) or not manifest["tables"] \
            or not isinstance(manifest.get("relations"), dict):
        raise RecoveryError("Backup lacks database verification state.")
    for table, state in manifest["tables"].items():
        if not IDENTIFIER.fullmatch(table) or not isinstance(state, dict):
            raise RecoveryError("Backup contains invalid table verification state.")
        checked_size(state.get("rows"))
        if not isinstance(state.get("columns"), list) or not state["columns"] \
                or any(not isinstance(name, str) or not IDENTIFIER.fullmatch(name)
                       for name in state["columns"]) \
                or any(not isinstance(state.get(name), str) or not SHA.fullmatch(state[name])
                       for name in ("rowDigestXor", "rowDigestSum")):
            raise RecoveryError("Backup contains invalid table verification state.")
    for name, count in manifest["relations"].items():
        if name not in RELATIONS:
            raise RecoveryError("Backup contains unknown relationship verification state.")
        checked_size(count)
    if {"archive_blockchain_evidence", "archives"}.issubset(manifest["tables"]) \
            and "evidence_archive" not in manifest["relations"]:
        raise RecoveryError("Backup lacks blockchain evidence/archive linkage verification.")
    references = manifest.get("referencedObjects")
    if not isinstance(references, list):
        raise RecoveryError("Backup lacks database/object linkage evidence.")
    assert_references_present(references, objects)
    return manifest


class Sandbox:
    """Owns only uniquely labelled containers/networks/volumes created by this invocation."""
    def __init__(self):
        self.id = uuid.uuid4().hex[:12]
        self.prefix = "reform-recovery-" + self.id
        self.containers = []
        self.volumes = []
        self.network = None
        self.runtime = private_directory(
            ROOT / ".local/recovery-runtime" / self.id, new=True,
        )

    def docker(self, *arguments, **kwargs):
        return run(["docker", *arguments], **kwargs)

    def owned(self, resource, kind):
        value = self.docker(kind, "inspect", resource, "--format",
                            "{{ index .Labels \"" + LABEL + "\" }}").decode().strip()
        return value == self.id

    def setup(self):
        self.network = self.prefix + "-network"
        self.docker("network", "create", "--internal", "--label", LABEL + "=" + self.id,
                    self.network)
        for suffix in ("mysql", "objects"):
            volume = self.prefix + "-" + suffix
            self.docker("volume", "create", "--label", LABEL + "=" + self.id, volume)
            self.volumes.append(volume)
        self.mysql_password = secrets.token_urlsafe(36)
        self.minio_user = "reform" + secrets.token_hex(8)
        self.minio_password = secrets.token_urlsafe(36)
        private_directory(self.runtime / "mysql")
        private_directory(self.runtime / "minio")
        private_write(self.runtime / "mysql/.env.local", (
            "MYSQL_ROOT_PASSWORD=" + self.mysql_password + "\nMYSQL_ROOT_HOST=%\n"
            "MYSQL_DATABASE=" + DATABASE + "\n"
        ).encode())
        private_write(self.runtime / "minio/.env.local", (
            "MINIO_ROOT_USER=" + self.minio_user
            + "\nMINIO_ROOT_PASSWORD=" + self.minio_password + "\n"
        ).encode())
        # Image IDs are resolved from the operator's official local images; there is no pull or remote execution.
        architecture = self.docker("info", "--format", "{{.Architecture}}").decode().strip()
        if architecture not in MYSQL_RECOVERY_IMAGES:
            raise RecoveryError("No pinned native MySQL recovery image for this Docker architecture.")
        mysql_image = self.docker(
            "image", "inspect", MYSQL_RECOVERY_IMAGES[architecture], "--format", "{{.Id}}",
        ).decode().strip()
        minio_image = self.docker("image", "inspect", "minio/minio:latest", "--format", "{{.Id}}").decode().strip()
        self.images = {"mysql": mysql_image, "minio": minio_image}
        for suffix, image, destination, command in (
            ("mysql", mysql_image, "/var/lib/mysql", ()),
            ("minio", minio_image, "/data", ("server", "/data", "--address", ":9000")),
        ):
            name = self.prefix + "-" + suffix
            volume = self.volumes[0 if suffix == "mysql" else 1]
            self.containers.append(name)
            self.docker(
                "run", "-d", "--name", name, "--label", LABEL + "=" + self.id,
                "--network", self.network, "--env-file",
                str(self.runtime / suffix / ".env.local"),
                "--mount",
                f"type=volume,src={volume},dst={destination}",
                "--memory", "2g" if suffix == "mysql" else "768m",
                "--pids-limit", "256", "--security-opt", "no-new-privileges:true",
                image, *command,
            )
        self.mysql_name, self.minio_name = self.containers
        private_directory(self.runtime / "helper")
        private_write(self.runtime / "helper/.env.local", (
            "AIFIX_RECOVERY_SANDBOX=" + self.id
            + "\nDB_HOST=" + self.mysql_name + "\nDB_PORT=3306\nDB_USERNAME=root\nDB_PASSWORD="
            + self.mysql_password + "\nS3_ENDPOINT=http://" + self.minio_name + ":9000\n"
            + "S3_ACCESS_KEY=" + self.minio_user + "\nS3_SECRET_KEY=" + self.minio_password + "\n"
        ).encode())

    def verify_inside(self, root):
        image = self.docker(
            "image", "inspect", "reform-aifix-ops:0.1.0", "--format", "{{.Id}}",
        ).decode().strip()
        self.images["opsHelper"] = image
        # Colima exposes a bind-mount's root as UID 0 even when its children retain the Mac UID.
        # Keep the real backup 0700. A hard-linked verification view has a traversable mount root,
        # but is still hidden below this invocation's 0700 runtime directory on the host.
        staging = self.runtime / "backup-view"
        shutil.copytree(root, staging, copy_function=private_link_or_copy)
        staging.chmod(0o755)
        name = self.prefix + "-helper"
        self.containers.append(name)
        output = self.docker(
            "run", "--name", name, "--label", LABEL + "=" + self.id,
            "--network", self.network, "--env-file", str(self.runtime / "helper/.env.local"),
            "--mount", f"type=bind,src={staging.resolve()},dst=/backup,readonly",
            "--user", f"{os.getuid()}:{os.getgid()}",
            "--read-only", "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m",
            "--memory", "1g", "--pids-limit", "128", "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges:true", image,
            timeout=900, allowed_returncodes=(0, 2),
        )
        try:
            result = json.loads(output)
        except json.JSONDecodeError as error:
            raise RecoveryError("Sandbox verifier did not return a valid report.") from error
        if not isinstance(result, dict) or result.get("status") != "PASS":
            message = result.get("message", "") if isinstance(result, dict) else ""
            raise RecoveryError("Sandbox verification failed. " + str(message)[:500])
        return result

    def cleanup(self):
        failures = []
        for name in reversed(self.containers):
            try:
                # Containers expose labels under Config; never remove a name merely because it matches a prefix.
                value = self.docker("inspect", name, "--format",
                                    "{{ index .Config.Labels \"" + LABEL + "\" }}").decode().strip()
                if value != self.id:
                    raise RecoveryError("Sandbox container ownership changed.")
                self.docker("rm", "-f", "-v", name)
            except RecoveryError:
                failures.append(name)
        for name in reversed(self.volumes):
            try:
                if not self.owned(name, "volume"):
                    raise RecoveryError("Sandbox volume ownership changed.")
                self.docker("volume", "rm", name)
            except RecoveryError:
                failures.append(name)
        if self.network:
            try:
                if not self.owned(self.network, "network"):
                    raise RecoveryError("Sandbox network ownership changed.")
                self.docker("network", "rm", self.network)
            except RecoveryError:
                failures.append(self.network)
        shutil.rmtree(self.runtime)
        if failures:
            raise RecoveryError("Some labelled rehearsal resources require manual cleanup.")


def private_link_or_copy(source, target):
    try:
        os.link(source, target)
    except OSError:
        shutil.copy2(source, target)
    return target


def wait_ready(sandbox, timeout=120):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            sandbox.docker(
                "exec", sandbox.mysql_name, "sh", "-c",
                'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql '
                "--protocol=TCP --host=127.0.0.1 --user=root --database=" + DATABASE
                + " --batch --skip-column-names --execute='SELECT 1'", timeout=5,
            )
            return
        except RecoveryError:
            time.sleep(1)
    raise RecoveryError("Isolated recovery services did not become ready.")


def verify_restored(root: Path, env):
    """Runs inside the internal-network verifier, which cannot address a production instance."""
    identifier = env.get("AIFIX_RECOVERY_SANDBOX", "")
    prefix = "reform-recovery-" + identifier
    if not re.fullmatch(r"[0-9a-f]{12}", identifier) \
            or env.get("DB_HOST") != prefix + "-mysql" \
            or env.get("S3_ENDPOINT") != "http://" + prefix + "-minio:9000":
        raise RecoveryError("Recovery verification requires the generated sandbox addresses.")
    manifest = verify_backup(root)
    deadline = time.monotonic() + 120
    while True:
        try:
            connection = database_connection(env)
            connection.close()
            client = s3_client(env)
            try:
                client.list_buckets()
            finally:
                client.close()
            break
        except Exception as error:
            if time.monotonic() >= deadline:
                raise RecoveryError("Sandbox verifier could not reach its isolated services.") from error
            time.sleep(1)
    client = s3_client(env)
    try:
        client.create_bucket(Bucket=BUCKET)
        for item in manifest["objects"]:
            with safe_file(root, item["path"]).open("rb") as stream:
                client.put_object(
                    Bucket=BUCKET, Key=item["key"], Body=stream,
                    ContentType=item.get("contentType", "application/octet-stream"),
                    Metadata=item.get("metadata", {}),
                )
        returned = inventory(client)
        if {(item["key"], item["byteSize"]) for item in returned} != {
            (item["key"], item["byteSize"]) for item in manifest["objects"]
        }:
            raise RecoveryError("Restored object inventory does not match.")
        for item in manifest["objects"]:
            response = client.get_object(Bucket=BUCKET, Key=item["key"])
            if response.get("Metadata", {}) != item.get("metadata", {}) \
                    or response.get("ContentType", "application/octet-stream") \
                    != item.get("contentType", "application/octet-stream"):
                raise RecoveryError("Restored object metadata differs from the backup.")
            digest, length = hashlib.sha256(), 0
            with contextlib.closing(response["Body"]):
                for chunk in iter(lambda: response["Body"].read(CHUNK), b""):
                    digest.update(chunk)
                    length += len(chunk)
            if digest.hexdigest() != item["sha256"] or length != item["byteSize"]:
                raise RecoveryError("Restored object bytes do not match the backup.")
    finally:
        client.close()
    connection = database_connection(env)
    try:
        state = table_state(connection)
        relation_state = relations(connection, state)
        if state != manifest["tables"]:
            raise RecoveryError("Restored table counts or row fingerprints differ.")
        if relation_state != manifest["relations"]:
            raise RecoveryError("Restored business relationships differ.")
        references = object_references(connection, state)
        if references != manifest["referencedObjects"]:
            raise RecoveryError("Restored database/object links differ.")
        assert_references_present(references, manifest["objects"])
    finally:
        connection.close()
    return {
        "status": "PASS", "tablesVerified": len(state), "tableState": state,
        "relationsVerified": relation_state, "objectsVerified": len(manifest["objects"]),
        "objectBytesVerified": manifest["objectBytes"],
        "referencedObjectsVerified": len(references),
    }


def inside_main():
    """Emit safe structured failure evidence instead of logging a credential-bearing SDK error."""
    try:
        result = verify_restored(Path("/backup"), dict(os.environ))
        code = 0
    except Exception as error:
        result = {
            "status": "FAIL", "failureType": type(error).__name__,
            "message": str(error) if isinstance(error, RecoveryError)
            else "The isolated verifier could not finish its database/object checks.",
        }
        code = 2
    print(json.dumps(result, ensure_ascii=False))
    raise SystemExit(code)


def rehearse(root: Path, report_path: Path, after_restore=None):
    """An optional in-process acceptance hook runs inside the owned sandbox before cleanup.

    The trusted caller must label/register any containers it adds in sandbox.containers.
    There is intentionally no CLI option for arbitrary targets or leaving a sandbox running.
    """
    manifest = verify_backup(root)
    sandbox = Sandbox()
    report = {"kind": "REFORM_ISOLATED_RECOVERY", "startedAt": utc_now(),
              "status": "RUNNING", "backupManifestSha256": hash_file(root / "manifest.json")[1],
              "sourceDatabaseChanged": False, "sourceBucketChanged": False,
              "sandboxId": sandbox.id, "sandboxPrefix": sandbox.prefix}
    problem = None
    try:
        sandbox.setup()
        wait_ready(sandbox)
        with safe_file(root, manifest["sql"]["path"]).open("rb") as stream:
            sandbox.docker(
                "exec", "-i", sandbox.mysql_name, "sh", "-c",
                'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --protocol=socket --user=root '
                "--binary-mode --local-infile=0 --database=" + DATABASE,
                stdin=stream, timeout=600,
            )
        report.update(sandbox.verify_inside(root))
        report.update({
            "imageIds": sandbox.images,
            "isolation": {"network": "internal", "ports": "none",
                          "database": DATABASE, "bucket": BUCKET,
                          "backupMount": "read-only", "dockerSocketMounted": False},
        })
        if after_restore is not None:
            result = after_restore(sandbox, manifest)
            if not isinstance(result, dict) or result.get("status") != "PASS":
                raise RecoveryError("Container acceptance hook did not verify success.")
            report["containerSmoke"] = result
    except Exception as error:
        problem = error
        report.update({"status": "FAIL", "failure": type(error).__name__,
                       "failureMessage": str(error) if isinstance(error, RecoveryError)
                       else "Unexpected operational failure."})
    finally:
        try:
            sandbox.cleanup()
            report["sandboxCleaned"] = True
        except RecoveryError as error:
            report["sandboxCleaned"] = False
            report["status"] = "FAIL"
            problem = problem or error
        report["finishedAt"] = utc_now()
        private_directory(report_path.parent)
        private_write(report_path, (canonical(report) + "\n").encode())
    if problem:
        if isinstance(problem, RecoveryError):
            raise problem
        raise RecoveryError("Recovery rehearsal failed; inspect its private report.") from problem
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create", help="Cold-copy this project's database and bucket")
    create.add_argument("--quiesced", action="store_true")
    create.add_argument("--output", type=Path, default=ROOT / ".local/backups")
    verify = commands.add_parser("verify", help="Verify a backup directory without contacting services")
    verify.add_argument("backup", type=Path)
    recovery = commands.add_parser("rehearse", help="Restore exclusively into disposable labelled containers")
    recovery.add_argument("backup", type=Path)
    recovery.add_argument("--report", type=Path, default=ROOT / ".run/recovery"
                          / ("report-" + uuid.uuid4().hex[:12] + ".json"))
    args = parser.parse_args()
    try:
        if args.command == "create":
            result = create_backup(args.output, quiesced=args.quiesced)
        elif args.command == "verify":
            value = verify_backup(args.backup)
            result = {"status": "PASS", "tables": len(value["tables"]),
                      "objects": value["objectCount"], "objectBytes": value["objectBytes"]}
        else:
            result = rehearse(args.backup, args.report)
            result = {key: value for key, value in result.items()
                      if key in ("status", "tablesVerified", "objectsVerified", "sandboxCleaned")}
            result["report"] = str(args.report)
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except Exception as error:
        # Third-party error text can echo URLs/configuration. Emit only known-safe messages.
        message = str(error) if isinstance(error, RecoveryError) else "Operational failure; see prerequisites."
        print(message, file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
