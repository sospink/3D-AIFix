#!/usr/bin/env python3
"""Real local overview/RBAC acceptance; creates only an explicit synthetic QA project.

Does not invoke a model, repair, review/adopt, archive an asset, or submit a chain
transaction. Successful QA accounts remain enabled for the parent browser pass;
credentials are written only to an ignored mode-0600 file.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import secrets
import sys
import time
import uuid
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from acceptance import Session, require  # noqa: E402
from dev import environment  # noqa: E402

ZONE = ZoneInfo("Asia/Shanghai")
OBJ = b"""# REFORM overview QA: synthetic open box, mm/Y-up, not a scanner sample
v -20 0 -15
v 20 0 -15
v 20 0 15
v -20 0 15
v -20 50 -15
v 20 50 -15
v 20 50 15
v -20 50 15
f 1 4 3 2
f 1 2 6 5
f 2 3 7 6
f 3 4 8 7
f 4 1 5 8
"""


def private_json(path: Path, value):
    flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC
    descriptor = os.open(path, flags, 0o600)
    try:
        os.fchmod(descriptor, 0o600)
        with os.fdopen(descriptor, "w") as stream:
            json.dump(value, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
    except BaseException:
        try:
            os.close(descriptor)
        except OSError:
            pass
        raise


def business_day(value):
    # Java business TIMESTAMP fields use the JDBC UTC connection convention.
    # The independent oracle reads raw SQL fields rather than reusing API buckets.
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(ZONE).date().isoformat()


class SqlOracle:
    def __init__(self, config):
        import pymysql
        self.connection = pymysql.connect(
            host=config.get("DB_HOST", "127.0.0.1"),
            port=int(config.get("DB_PORT", "3306")),
            user=config["DB_USERNAME"],
            password=config["DB_PASSWORD"],
            database="reform_aifix",
            autocommit=True,
            connect_timeout=5,
            read_timeout=10,
        )

    def scalar(self, sql, values):
        with self.connection.cursor() as cursor:
            cursor.execute(sql, values)
            return cursor.fetchone()[0]

    def verify(self, project, overview):
        total = self.scalar(
            "SELECT COUNT(*) FROM assets WHERE project_id=%s AND deleted=false", (project,))
        archives = self.scalar(
            "SELECT COUNT(*) FROM archives r JOIN assets a ON a.id=r.asset_id "
            "AND a.project_id=r.project_id WHERE r.project_id=%s AND a.deleted=false", (project,))
        evidence = self.scalar(
            "SELECT COUNT(*) FROM archive_blockchain_evidence e JOIN assets a ON a.id=e.asset_id "
            "AND a.project_id=e.project_id WHERE e.project_id=%s AND a.deleted=false "
            "AND e.status='CONFIRMED'", (project,))
        metrics = overview["metrics"]
        require(metrics["assetTotal"] == total, "SQL total differs from API")
        require(metrics["archiveTotal"] == archives, "SQL archive total differs from API")
        require(metrics["evidenceConfirmedTotal"] == evidence, "SQL evidence total differs from API")
        counters = {}
        queries = {
            "imported": "SELECT created_at FROM assets WHERE project_id=%s AND deleted=false",
            "archived": "SELECT r.created_at FROM archives r JOIN assets a ON a.id=r.asset_id "
                        "AND a.project_id=r.project_id WHERE r.project_id=%s AND a.deleted=false",
        }
        for key, query in queries.items():
            with self.connection.cursor() as cursor:
                cursor.execute(query, (project,))
                counters[key] = Counter(business_day(row[0]) for row in cursor.fetchall())
        for point in overview["trend"]:
            for key in ("imported", "archived"):
                require(point[key] == counters[key][point["date"]],
                        "SQL UTC/ShangHai daily count differs for " + point["date"] + " / " + key)
        return {"assetTotal": total, "archiveTotal": archives,
                "evidenceConfirmedTotal": evidence, "daysChecked": len(overview["trend"])}

    def close(self):
        self.connection.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--visual-project", help="Explicitly authorized existing project for browser accounts")
    parser.add_argument("--project-limit", type=int, default=5)
    parser.add_argument("--timeout", type=int, default=120)
    args = parser.parse_args()
    require(1 <= args.project_limit <= 10, "Project read limit must be between 1 and 10")
    config = environment()
    base = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    run = uuid.uuid4().hex[:10]
    output = ROOT / ".run/workspace-overview" / run
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    fixture = output / "synthetic-open-box.obj"
    fixture.write_bytes(OBJ)
    report = {
        "runId": run, "status": "RUNNING", "source": "REAL_MYSQL_API_CPU_WORKER",
        "checks": [], "modelCallsMade": False, "chainTransactionsCreated": False,
        "historicalAssetRecordsModified": False, "assetIds": [],
    }
    browser = {"runId": run, "projectId": None, "visualProjectId": args.visual_project, "accounts": {}}
    private_path = output / "browser-accounts.private.json"
    admin = Session(base)
    clients = {}
    created_users = []
    granted = []
    project_id = None
    oracle = None

    def passed(name, detail=None):
        item = {"name": name, "status": "PASS"}
        if detail is not None:
            item["detail"] = detail
        report["checks"].append(item)
        print("PASS " + name, flush=True)

    def summary(session, project, days=7):
        result = session.request(f"/projects/{project}/overview?days={days}")
        require(result["projectId"] == project, "Overview project binding changed")
        require(result["days"] == days and len(result["trend"]) == days, "Daily series length invalid")
        require(result["timezone"] == "Asia/Shanghai", "Missing explicit overview timezone")
        require(result["trend"][-1]["date"] == result["today"], "Series does not end today")
        require(sum(item["count"] for item in result["stages"]) == result["metrics"]["assetTotal"],
                "Stage distribution differs from total assets")
        return result

    def add_member(project, name, role):
        admin.request(f"/projects/{project}/members/{name}", "PUT",
                      {"role": role}, expected=(200, 201, 204))
        granted.append((project, name))

    try:
        admin.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        oracle = SqlOracle(config)
        existing = admin.request("/projects")
        if args.visual_project:
            require(any(item["id"] == args.visual_project for item in existing),
                    "Explicit visual project does not exist")
        chosen = existing[:args.project_limit]
        if args.visual_project and not any(item["id"] == args.visual_project for item in chosen):
            chosen.append(next(item for item in existing if item["id"] == args.visual_project))
        existing_checks = []
        for project in chosen:
            overview = summary(admin, project["id"])
            assets = admin.request(f"/assets?projectId={project['id']}&page=1&size=6")
            require(overview["metrics"]["assetTotal"] == assets["total"],
                    "Existing overview only counted a truncated first page")
            sql = oracle.verify(project["id"], overview)
            existing_checks.append({"projectId": project["id"], **sql})
        passed("existing_project_totals_and_daily_series_match_real_sql", existing_checks)
        project = admin.request("/projects", "POST", {
            "name": "工作概览独立验收 " + run,
            "description": "合成小模型实际上传与CPU分析；不调用模型、不修复、不采用、不写链",
        }, expected=(201,))
        project_id = project["id"]
        browser["projectId"] = project_id
        report["projectId"] = project_id
        empty = summary(admin, project_id)
        empty30 = summary(admin, project_id, 30)
        require(empty["metrics"]["assetTotal"] == 0 and empty30["metrics"]["assetTotal"] == 0,
                "Empty project did not return real zeros")
        require(all(point["imported"] == point["archived"] == 0 for point in empty30["trend"]),
                "Empty trend contains fabricated values")
        require(not empty["assets"] and not empty["activity"], "Empty project contains demo content")
        passed("empty_project_true_zeros_and_seven_thirty_day_series")
        for role in ("reviewer", "editor", "viewer", "outsider"):
            name = "ov_" + run + "_" + role
            password = "Aa1!" + secrets.token_urlsafe(18)
            admin.request("/users", "POST", {
                "username": name, "displayName": "概览验收 · " + role,
                "password": password, "role": "MEMBER",
            }, expected=(200, 201))
            created_users.append(name)
            browser["accounts"][role] = {"username": name, "password": password, "role": role.upper()}
            private_json(private_path, browser)
            member = Session(base)
            member.login(name, password)
            clients[role] = member
            if role != "outsider":
                add_member(project_id, name, role.upper())
                if args.visual_project:
                    add_member(args.visual_project, name, role.upper())
        for role, mode in (("reviewer", "REVIEW"), ("editor", "OPERATIONS"), ("viewer", "OPERATIONS")):
            require(summary(clients[role], project_id)["viewMode"] == mode, "Role mode mismatch: " + role)
        require(summary(admin, project_id)["viewMode"] == "OPERATIONS", "Admin did not use operations")
        changed_name = browser["accounts"]["reviewer"]["username"]
        admin.request(f"/projects/{project_id}/members/{changed_name}", "PUT", {"role": "VIEWER"})
        require(summary(clients["reviewer"], project_id)["viewMode"] == "OPERATIONS",
                "Changed project role did not change view mode")
        admin.request(f"/projects/{project_id}/members/{changed_name}", "PUT", {"role": "REVIEWER"})
        require(summary(clients["reviewer"], project_id)["viewMode"] == "REVIEW",
                "Restored project role did not restore review view")
        passed("role_modes_admin_precedence_and_current_membership_change")
        for value in ("0", "8", "31", "all", "7.0"):
            admin.request(f"/projects/{project_id}/overview?days={value}", expected=(400,))
        clients["outsider"].request(f"/projects/{project_id}/overview", expected=(403, 404))
        Session(base).request(f"/projects/{project_id}/overview", expected=(401,))
        viewer_name = browser["accounts"]["viewer"]["username"]
        admin.request("/users/" + viewer_name, "PATCH", {"enabled": False}, expected=(200, 204))
        clients["viewer"].request(f"/projects/{project_id}/overview", expected=(401,))
        admin.request("/users/" + viewer_name, "PATCH", {"enabled": True}, expected=(200, 204))
        clients["viewer"].login(viewer_name, browser["accounts"]["viewer"]["password"])
        passed("invalid_days_anonymous_outsider_and_disabled_session_rejected")
        for index in range(8):
            created = clients["editor"].request("/assets", "POST", multipart=({
                "projectId": project_id, "name": f"概览合成开口盒 {index + 1}",
                "units": "mm", "upAxis": "Y",
            }, fixture), expected=(201,))
            report["assetIds"].append(created["id"])
        deadline = time.monotonic() + args.timeout
        while True:
            details = [admin.request("/assets/" + asset_id) for asset_id in report["assetIds"]]
            require(all(item["status"] not in ("FAILED", "ANALYSIS_FAILED") for item in details),
                    "Actual CPU analysis failed")
            if all(item["status"] == "READY" for item in details):
                break
            require(time.monotonic() < deadline, "Actual CPU analysis timed out")
            time.sleep(1)
        current = summary(admin, project_id)
        require(current["metrics"]["assetTotal"] == 8 and len(current["assets"]) == 8,
                "Overview counts truncated the eight real uploads")
        require(current["metrics"]["processedTaskTotal"] == 8, "CPU completion count differs")
        report["sqlOracle"] = oracle.verify(project_id, current)
        passed("eight_real_obj_uploads_and_cpu_analysis_not_first_six")
        clients["viewer"].request("/assets", "POST", multipart=({
            "projectId": project_id, "name": "访客不可导入", "units": "mm", "upAxis": "Y",
        }, fixture), expected=(403,))
        require(summary(admin, project_id)["metrics"]["assetTotal"] == 8, "Denied import created an asset")
        passed("viewer_import_denied_on_backend_without_extra_asset")
        for role in ("reviewer", "editor", "viewer"):
            value = summary(clients[role], project_id, 30)
            require(value["metrics"]["assetTotal"] == 8, "Member total differs from real project")
        db_records = oracle.scalar(
            "SELECT COUNT(*) FROM archive_blockchain_evidence WHERE project_id=%s", (project_id,))
        require(db_records == 0 and current["metrics"]["archiveTotal"] == 0,
                "Overview acceptance unexpectedly created archive/evidence")
        passed("all_member_views_thirty_days_and_no_archive_or_chain_side_effects")
        report["status"] = "PASS"
        report["retainedForBrowser"] = True
        report["enabledQaUsers"] = created_users
        report["grantedMemberships"] = [{"projectId": project, "username": name} for project, name in granted]
        report["cleanupRequiredAfterBrowser"] = True
        private_json(private_path, browser)
    except Exception as error:
        report["status"] = "FAIL"
        report["failure"] = str(error)
        cleanup = []
        for project, name in reversed(granted):
            try:
                admin.request(f"/projects/{project}/members/{name}", "DELETE", expected=(200, 204, 404))
            except Exception as cause:
                cleanup.append({"resource": "membership", "projectId": project, "username": name,
                                "errorType": type(cause).__name__})
        for name in created_users:
            try:
                admin.request("/users/" + name, "PATCH", {"enabled": False}, expected=(200, 204))
            except Exception as cause:
                cleanup.append({"resource": "user", "username": name, "errorType": type(cause).__name__})
        if project_id:
            try:
                jobs = admin.request(f"/jobs?projectId={project_id}&page=1&size=100")
                for job in jobs["items"]:
                    if job["status"] in ("QUEUED", "RUNNING", "CANCEL_REQUESTED"):
                        admin.request("/jobs/" + job["id"] + "/cancel", "POST", {},
                                      expected=(200, 204, 409))
                for asset_id in report["assetIds"]:
                    admin.request("/assets/" + asset_id, "DELETE", expected=(200, 204, 409))
                admin.request("/projects/" + project_id, "DELETE", expected=(204, 409))
                remaining = admin.request("/projects/" + project_id, expected=(200, 404))
                if remaining and remaining.get("id") == project_id:
                    visible = admin.request(f"/assets?projectId={project_id}&page=1&size=1")
                    report["remainingQaProject"] = {
                        "projectId": project_id, "status": remaining.get("status"),
                        "visibleAssetCount": visible["total"],
                        "reason": "Normal cancellation/deletion guards retained QA data",
                    }
            except Exception as cause:
                cleanup.append({"resource": "qaProject", "projectId": project_id,
                                "errorType": type(cause).__name__})
        report["cleanupProblems"] = cleanup
        report["retainedForBrowser"] = False
        raise
    finally:
        if oracle:
            oracle.close()
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
        print(str(output / "report.json"), flush=True)


if __name__ == "__main__":
    main()
