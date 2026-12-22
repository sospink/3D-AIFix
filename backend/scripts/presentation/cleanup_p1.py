#!/usr/bin/env python3
"""Preview or remove only the exact P1 QA resources recorded in its report.

Default is read-only against DB/S3/native history. --execute additionally requires
the project's API to be stopped and all jobs idle. It never deletes accounts,
formal archives, external blockchain history or unrecorded projects.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
import uuid

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts/ops"))
import backup  # noqa: E402

DEFAULT = ROOT / ".run/p1-20261207"
PRIORITY = [
    "upload_staging_objects", "upload_session_chunks", "vision_requests",
    "asset_references", "asset_version_contexts", "asset_working_actions", "review_decisions",
    "asset_files", "repair_plans", "asset_versions", "task_runs", "upload_sessions", "assets",
    "repair_template_revisions", "repair_templates", "project_download_policies",
    "project_members", "audit_events", "projects",
]
OBJECT_TABLES = ["asset_files", "asset_references", "upload_session_chunks", "upload_staging_objects"]
ID_COLUMNS = {"id", "project_id", "asset_id", "version_id", "asset_version_id",
              "input_version_id", "source_version_id", "task_id", "plan_id", "session_id"}


def require(condition, message):
    if not condition:
        raise backup.RecoveryError(message)


def digest(value):
    return hashlib.sha256(backup.canonical(value).encode()).hexdigest()


def safe_uuid(value):
    require(isinstance(value, str), "Missing exact UUID")
    try:
        require(str(uuid.UUID(value)) == value.lower(), "Invalid exact UUID")
    except ValueError:
        raise backup.RecoveryError("Invalid exact UUID") from None
    return value.lower()


def query(connection, sql, values=()):
    with connection.cursor() as cursor:
        cursor.execute(sql, values)
        names = [column[0] for column in cursor.description]
        return [dict(zip(names, row)) for row in cursor.fetchall()]


def condition(column, values):
    values = sorted(set(values))
    require(backup.IDENTIFIER.fullmatch(column), "Unsafe column identifier")
    return (f"`{column}` IN ({','.join(['%s'] * len(values))})", values) if values else ("0", [])


def combine(*parts):
    return "(" + " OR ".join(part[0] for part in parts) + ")", [
        value for part in parts for value in part[1]]


def outside_scope(expression):
    # Nullable relationship columns make an unmatched OR expression UNKNOWN,
    # not FALSE. Treat UNKNOWN as outside the selected disposable scope.
    return f"NOT COALESCE(({expression}), 0)"


def selected(connection, table, selector):
    require(backup.IDENTIFIER.fullmatch(table), "Unsafe table identifier")
    return query(connection, f"SELECT * FROM `{table}` WHERE {selector[0]}", selector[1])


def schema(connection):
    columns = query(connection,
        "SELECT TABLE_NAME,COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=%s",
        (backup.DATABASE,))
    tables = {}
    for column in columns:
        tables.setdefault(column["TABLE_NAME"], set()).add(column["COLUMN_NAME"])
    foreign = query(connection,
        "SELECT TABLE_NAME,COLUMN_NAME,REFERENCED_TABLE_NAME,REFERENCED_COLUMN_NAME,CONSTRAINT_NAME "
        "FROM information_schema.KEY_COLUMN_USAGE "
        "WHERE TABLE_SCHEMA=%s AND REFERENCED_TABLE_NAME IS NOT NULL", (backup.DATABASE,))
    return tables, foreign


def scope_from_report(report, smoke_project, smoke_task):
    require(report.get("source") == "REAL_LOCAL_P1_API" and report.get("status") == "PASS",
            "Only a successful recorded P1 workflow may be cleaned")
    run_id = report.get("runId", "")
    require(re.fullmatch(r"[a-f0-9]{10}", run_id), "Unexpected P1 run identifier")
    project_id = safe_uuid(report["projectId"])
    require(bool(smoke_project) == bool(smoke_task), "Supply both exact smoke project/task IDs")
    scope = {
        "runId": run_id, "projectIds": [project_id], "qaProjectId": project_id,
        "assetIds": [], "versionIds": [], "fileIds": [], "taskIds": [], "planIds": [],
        "uploadSessionIds": [], "smokeProjectId": None, "smokeTaskId": None,
    }
    for item in report["resourceIds"].values():
        scope["assetIds"].append(safe_uuid(item["assetId"]))
        for key in ("versionIds", "fileIds", "taskIds", "planIds"):
            scope[key].extend(safe_uuid(value) for value in item[key])
    scope["uploadSessionIds"] = [safe_uuid(item["uploadSessionId"]) for item in report["assets"].values()]
    if smoke_project:
        scope["smokeProjectId"], scope["smokeTaskId"] = safe_uuid(smoke_project), safe_uuid(smoke_task)
        scope["projectIds"].append(scope["smokeProjectId"])
        scope["taskIds"].append(scope["smokeTaskId"])
    for key, values in list(scope.items()):
        if isinstance(values, list):
            scope[key] = sorted(set(values))
    require(len(scope["assetIds"]) == 2 and len(scope["planIds"]) == 2, "P1 resource ledger differs")
    return scope


def selectors_for(scope):
    projects, assets = scope["projectIds"], scope["assetIds"]
    tasks, versions = scope["taskIds"], scope["versionIds"]
    sessions = scope["uploadSessionIds"]
    resources = set(projects + assets + tasks + versions + scope["fileIds"] + scope["planIds"] + sessions)
    return {
        "projects": condition("id", projects),
        "assets": condition("project_id", projects),
        "task_runs": combine(condition("project_id", projects), condition("asset_id", assets),
                             condition("id", tasks)),
        "asset_versions": condition("asset_id", assets),
        "asset_files": combine(condition("asset_id", assets), condition("task_id", tasks)),
        "repair_plans": condition("asset_id", assets),
        "review_decisions": condition("asset_id", assets),
        "asset_references": condition("asset_id", assets),
        "asset_version_contexts": condition("asset_id", assets),
        "asset_working_actions": condition("asset_id", assets),
        "vision_requests": combine(condition("project_id", projects), condition("asset_id", assets)),
        "upload_sessions": combine(condition("project_id", projects), condition("id", sessions)),
        "upload_session_chunks": condition("session_id", sessions),
        "upload_staging_objects": condition("session_id", sessions),
        "repair_templates": condition("project_id", projects),
        "repair_template_revisions": condition("project_id", projects),
        "project_download_policies": condition("project_id", projects),
        "project_members": condition("project_id", projects),
        "audit_events": condition("resource_id", resources),
    }


def assert_ids(rows, expected, label):
    require({row["id"] for row in rows} == set(expected), label + " differs from explicit report IDs")


def assert_scope(connection, tables, scope, selectors):
    require(set(selectors) <= set(tables), "Expected QA tables are missing")
    projects = selected(connection, "projects", selectors["projects"])
    assert_ids(projects, scope["projectIds"], "QA projects")
    for project in projects:
        if project["id"] == scope["qaProjectId"]:
            require(project["name"] == "P1流程核查 " + scope["runId"], "P1 project identity changed")
        else:
            require(project["id"] == scope["smokeProjectId"] and project["name"] == "平台联通验证",
                    "Exact smoke project identity changed")
    assets = selected(connection, "assets", selectors["assets"])
    assert_ids(assets, scope["assetIds"], "QA assets")
    require(all(asset["project_id"] == scope["qaProjectId"] for asset in assets),
            "Unrecorded smoke asset or cross-project asset")
    versions = selected(connection, "asset_versions", selectors["asset_versions"])
    assert_ids(versions, scope["versionIds"], "QA versions")
    files = selected(connection, "asset_files", selectors["asset_files"])
    assert_ids(files, scope["fileIds"], "QA files")
    require(all(file["asset_id"] in scope["assetIds"]
                and (not file["version_id"] or file["version_id"] in scope["versionIds"]) for file in files),
            "File references outside the QA scope")
    plans = selected(connection, "repair_plans", selectors["repair_plans"])
    assert_ids(plans, scope["planIds"], "QA plans")
    tasks = selected(connection, "task_runs", selectors["task_runs"])
    assert_ids(tasks, scope["taskIds"], "QA tasks")
    require(all(task["status"] in ("COMPLETED", "FAILED", "CANCELLED") for task in tasks),
            "QA tasks are still active")
    for task in tasks:
        if task["id"] == scope["smokeTaskId"]:
            require(task["task_type"] == "SYSTEM_PROBE" and task["asset_id"] is None
                    and task["plan_id"] is None and task["input_version_id"] is None,
                    "Exact smoke task is not a standalone system probe")
        else:
            require(task["project_id"] == scope["qaProjectId"]
                    and task["asset_id"] in scope["assetIds"], "Task belongs outside QA")
    sessions = selected(connection, "upload_sessions", selectors["upload_sessions"])
    assert_ids(sessions, scope["uploadSessionIds"], "QA upload sessions")
    require(all(item["project_id"] == scope["qaProjectId"] for item in sessions), "Cross-project upload session")
    blocked = combine(condition("project_id", scope["projectIds"]), condition("asset_id", scope["assetIds"]))
    for table in ("archives", "archive_blockchain_evidence"):
        require(not selected(connection, table, blocked), "QA already has archive/chain records; cleanup refused")
    # No silently omitted future table may retain a direct QA relation.
    for table, columns in tables.items():
        if table in selectors or table in ("archives", "archive_blockchain_evidence"):
            continue
        parts = [condition(column, scope[key]) for column, key in (
            ("project_id", "projectIds"), ("asset_id", "assetIds"), ("version_id", "versionIds"),
            ("asset_version_id", "versionIds"), ("task_id", "taskIds"), ("plan_id", "planIds"),
            ("session_id", "uploadSessionIds")) if column in columns]
        if parts:
            require(not selected(connection, table, combine(*parts)),
                    "Unreviewed table contains QA dependencies: " + table)
    return tasks


def foreign_key_order(connection, foreign, selectors, counts):
    dependencies = {table: set() for table, count in counts.items() if count}
    constraints = {}
    for edge in foreign:
        constraints.setdefault((edge["TABLE_NAME"], edge["CONSTRAINT_NAME"]), []).append(edge)
    for (child, _), edges in constraints.items():
        parent = edges[0]["REFERENCED_TABLE_NAME"]
        if parent not in dependencies:
            continue
        joined = " AND ".join(f"c.`{edge['COLUMN_NAME']}`=p.`{edge['REFERENCED_COLUMN_NAME']}`"
                              for edge in edges)
        parent_condition, parent_values = selectors[parent]
        child_condition, child_values = selectors.get(child, ("0", []))
        # Alias each column in scope conditions, which are constructed only by
        # condition()/combine(), never from user-provided SQL.
        parent_condition = re.sub(r"`([A-Za-z_]+)`", r"p.`\1`", parent_condition)
        child_condition = re.sub(r"`([A-Za-z_]+)`", r"c.`\1`", child_condition)
        rows = query(connection, f"SELECT COUNT(*) AS n FROM `{child}` c JOIN `{parent}` p ON {joined} "
                     f"WHERE {parent_condition} AND {outside_scope(child_condition)}", parent_values + child_values)
        require(rows[0]["n"] == 0, "Range-external foreign key references QA: " + child)
        if child in dependencies and child != parent:
            dependencies[parent].add(child)
    ordered = []
    while dependencies:
        ready = sorted((table for table, children in dependencies.items() if not children),
                       key=lambda table: PRIORITY.index(table))
        require(ready, "Cyclic QA foreign keys require manual review")
        ordered.extend(ready)
        for table in ready:
            del dependencies[table]
        for children in dependencies.values():
            children.difference_update(ready)
    return ordered


def row_fingerprints(connection, tables, selectors):
    result = {}
    for table in sorted(tables):
        selector = selectors.get(table, ("0", []))
        rows = query(connection, f"SELECT * FROM `{table}` WHERE {outside_scope(selector[0])}", selector[1])
        encoded = sorted(backup.canonical([backup.scalar(value) for value in row.values()]) for row in rows)
        result[table] = {"rows": len(encoded), "digest": digest(encoded)}
    return result


def objects_for_scope(connection, selectors):
    keys = set()
    for table in OBJECT_TABLES:
        keys.update(row["object_key"] for row in selected(connection, table, selectors[table])
                    if row.get("object_key"))
    for table in OBJECT_TABLES:
        key_condition = condition("object_key", keys)
        selector = selectors[table]
        rows = query(connection, f"SELECT COUNT(*) AS n FROM `{table}` "
                     f"WHERE {key_condition[0]} AND {outside_scope(selector[0])}", key_condition[1] + selector[1])
        require(rows[0]["n"] == 0, "Stored object is referenced outside QA: " + table)
    # Frozen archive manifests can contain historical references not represented
    # by an object_key column. Refuse even a textual exact-key dependency.
    for row in query(connection, "SELECT manifest_json FROM archives"):
        require(not any(key in row["manifest_json"] for key in keys),
                "A formal archive manifest mentions a QA object")
    return sorted(keys)


def trace_files(env, tasks):
    trace_root = Path(env.get("HARNESS_TRACE_ROOT", str(ROOT / ".local/harness-traces")))
    if not trace_root.is_absolute():
        trace_root = ROOT / trace_root
    trace_root = trace_root.resolve()
    require(trace_root.is_relative_to(ROOT) and not trace_root.is_symlink(), "Trace root outside project")
    planner_ids = {task["id"] for task in tasks if task["task_type"] == "AGENT_PLAN"}
    prefixes = tuple("plan-" + task_id + "-" for task_id in planner_ids)
    sessions, metadata = [], []
    for folder in (trace_root / "sessions").glob("*/*"):
        if not prefixes or not folder.name.startswith(prefixes):
            continue
        require(folder.is_dir() and not folder.is_symlink() and folder.resolve().is_relative_to(trace_root),
                "Unsafe QA trace directory")
        require(all(not item.is_symlink() for item in folder.rglob("*")), "Symlink inside QA trace")
        sessions.append(str(folder.relative_to(ROOT)))
    for path in (trace_root / "metadata").glob("*.json"):
        if not prefixes or not path.stem.startswith(prefixes):
            continue
        require(not path.is_symlink(), "Unsafe QA metadata file")
        data = json.loads(path.read_text())
        require(data.get("taskId") in planner_ids and data.get("sessionId") == path.stem,
                "Native metadata/task mismatch")
        metadata.append(str(path.relative_to(ROOT)))
    selected_paths = [ROOT / value for value in sessions + metadata]
    protected = {}
    for path in trace_root.rglob("*"):
        if not path.is_file() or any(path == target or target in path.parents for target in selected_paths):
            continue
        require(not path.is_symlink(), "Unsafe native history symlink")
        protected[str(path.relative_to(ROOT))] = hashlib.sha256(path.read_bytes()).hexdigest()
    return {"sessions": sorted(sessions), "metadata": sorted(metadata), "protectedFiles": protected}


def build_plan(connection, client, env, scope):
    tables, foreign = schema(connection)
    selectors = selectors_for(scope)
    tasks = assert_scope(connection, tables, scope, selectors)
    counts = {table: len(selected(connection, table, selector)) for table, selector in selectors.items()}
    order = foreign_key_order(connection, foreign, selectors, counts)
    keys = objects_for_scope(connection, selectors)
    inventory = backup.inventory(client)
    current = {item["key"]: item for item in inventory}
    traces = trace_files(env, tasks)
    relations = backup.relations(connection, {name: {} for name in tables})
    require(not any(relations.values()), "Database already has broken relations")
    return {
        "scope": scope, "database": backup.DATABASE, "bucket": backup.BUCKET,
        "deleteRows": counts, "deleteOrder": order,
        "objects": [current[key] for key in keys if key in current],
        "alreadyMissingObjects": [key for key in keys if key not in current],
        "protectedDatabase": row_fingerprints(connection, tables, selectors),
        "protectedObjectsDigest": digest([item for item in inventory if item["key"] not in keys]),
        "traces": traces, "schemaForeignKeysInspected": len(foreign),
        "preservesAccountsAndSessions": True, "preservesFormalArchivesAndChain": True,
    }, selectors


def save(path, result):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    temporary.replace(path)


def run(report_path, smoke_project, smoke_task, execute):
    report = json.loads(report_path.read_text())
    scope = scope_from_report(report, smoke_project, smoke_task)
    env = backup.config()
    if execute:
        backup.assert_api_stopped(env)
    connection, client = backup.database_connection(env), backup.s3_client(env)
    output = DEFAULT / ("cleanup-result.json" if execute else "cleanup-preview.json")
    try:
        if execute:
            backup.assert_idle(connection)
        plan, selectors = build_plan(connection, client, env, scope)
        result = {"executed": False, "status": "PREVIEW", "planHash": digest(plan), "plan": plan}
        save(output, result)
        if not execute:
            return result
        backup.assert_api_stopped(env)
        backup.assert_idle(connection)
        connection.begin()
        try:
            # Scoped project rows are locked before any delete. Every table
            # selector comes from the validated report UUID sets.
            with connection.cursor() as cursor:
                condition_text, values = selectors["projects"]
                cursor.execute(f"SELECT id FROM projects WHERE {condition_text} FOR UPDATE", values)
                for table in plan["deleteOrder"]:
                    expression, parameters = selectors[table]
                    cursor.execute(f"DELETE FROM `{table}` WHERE {expression}", parameters)
                    require(cursor.rowcount == plan["deleteRows"][table], "QA rows changed after preview")
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        result.update(status="DATABASE_COMMITTED", databaseCommitted=True)
        save(output, result)
        for begin in range(0, len(plan["objects"]), 1000):
            batch = plan["objects"][begin:begin + 1000]
            response = client.delete_objects(Bucket=backup.BUCKET,
                Delete={"Objects": [{"Key": item["key"]} for item in batch], "Quiet": True})
            require(not response.get("Errors"), "Some scoped QA objects remain; retain cleanup result")
        for relative in plan["traces"]["sessions"]:
            shutil.rmtree(ROOT / relative)
        for relative in plan["traces"]["metadata"]:
            (ROOT / relative).unlink()
        tables, _ = schema(connection)
        require(row_fingerprints(connection, tables, {}) == plan["protectedDatabase"],
                "Range-external database fingerprint changed")
        require(digest(backup.inventory(client)) == plan["protectedObjectsDigest"],
                "Range-external object inventory changed")
        for relative, expected in plan["traces"]["protectedFiles"].items():
            path = ROOT / relative
            require(path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == expected,
                    "Range-external native history changed")
        require(not any(backup.relations(connection, {name: {} for name in tables}).values()),
                "Relation verification failed after cleanup")
        result.update(executed=True, status="PASS", protectedFingerprintsUnchanged=True)
        save(output, result)
        report.update(cleaned=True, cleanupResult=str(output.relative_to(ROOT)))
        save(report_path, report)
        return result
    finally:
        connection.close()
        client.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", type=Path, default=DEFAULT / "report.json")
    parser.add_argument("--smoke-project")
    parser.add_argument("--smoke-task")
    parser.add_argument("--execute", action="store_true")
    args = parser.parse_args()
    try:
        result = run(args.report, args.smoke_project, args.smoke_task, args.execute)
        print(json.dumps({
            "status": result["status"], "executed": result["executed"], "planHash": result["planHash"],
            "projectIds": result["plan"]["scope"]["projectIds"],
            "deleteRows": result["plan"]["deleteRows"], "objects": len(result["plan"]["objects"]),
            "traceSessions": len(result["plan"]["traces"]["sessions"]),
            "traceMetadata": len(result["plan"]["traces"]["metadata"]),
        }, ensure_ascii=False, indent=2))
    except backup.RecoveryError as error:
        raise SystemExit(str(error)) from None


if __name__ == "__main__":
    main()
