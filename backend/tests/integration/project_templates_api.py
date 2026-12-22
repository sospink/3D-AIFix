#!/usr/bin/env python3
"""Independent live project lifecycle/template acceptance using isolated API-owned data."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import secrets
import sys
from threading import Barrier
import time
import urllib.parse
import uuid

from context_api import png, wait_analysis
from negative_api import Client, Failure, decoded, ensure

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from dev import environment  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--harness-paused", action="store_true",
                        help="Operator confirms this project's Harness runner is stopped.")
    parser.add_argument("--queued-gate", action="store_true",
                        help="Only run deterministic queued-task/archive races.")
    parser.add_argument("--workers-paused", action="store_true",
                        help="Operator confirms all this project's CPU Workers are stopped.")
    args = parser.parse_args()
    if not args.harness_paused:
        parser.error("Require --harness-paused; this script never starts/stops shared services.")
    if args.queued_gate and not args.workers_paused:
        parser.error("--queued-gate requires explicit --workers-paused confirmation.")

    config = environment()
    base = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    run_id = uuid.uuid4().hex[:10]
    output = ROOT / ".run/project-templates-negative" / run_id
    output.mkdir(parents=True, exist_ok=True)
    clients = []
    report = {
        "runId": run_id, "source": "INDEPENDENT_REAL_PROJECT_TEMPLATE_API",
        "phase": "QUEUED_GATE" if args.queued_gate else "CORE",
        "modelCallsMade": False, "databaseWritesThroughApiOnly": True,
        "operatorConfirmedHarnessPaused": True,
        "operatorConfirmedWorkersPaused": args.workers_paused,
        "checks": [], "status": "RUNNING",
        "notTested": ["real_model_execution_and_archive_template_snapshot"],
    }

    def client():
        result = Client(base)
        clients.append(result)
        return result

    def passed(name):
        report["checks"].append({"name": name, "status": "PASS"})
        print("PASS " + name, flush=True)

    def archived_rejection(account, method, path, **kwargs):
        response = account.call(method, path, expected=(409,), **kwargs)
        message = response.json().get("error", {}).get("message", "")
        ensure("归档" in message or "恢复" in message,
               "Conflict was not the project's archived-content gate: " + path)
        return response

    try:
        admin = client()
        admin.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        people = {}
        labels = ("owner",) if args.queued_gate else (
            "owner", "editor", "reviewer", "viewer", "outsider")
        for label in labels:
            username = "pt_" + run_id + "_" + label
            password = "P9!" + secrets.token_urlsafe(20)
            admin.call("POST", "/users", expected=(201,), json_body={
                "username": username, "displayName": "项目模板验收 " + label,
                "password": password, "role": "MEMBER",
            })
            account = client()
            account.login(username, password)
            people[label] = {"username": username, "client": account}
        owner = people["owner"]["client"]
        project = decoded(owner.call("POST", "/projects", expected=(201,), json_body={
            "name": ("排队门禁验收 " if args.queued_gate else "项目模板独立验收 ") + run_id,
            "description": "隔离API验收项目，不涉及真实扫描或用户工作资产。",
        }))
        project_id = project["id"]
        report["projectId"] = project_id
        project_path = "/projects/" + project_id
        template_path = project_path + "/repair-templates"
        fixture = ROOT / "backend/tests/fixtures/models/storage-lid-damaged.obj"
        source = fixture.read_bytes()

        def get_project():
            return decoded(owner.call("GET", project_path))

        def archive(account=owner, expected=(200,)):
            return account.call("POST", project_path + "/archive", expected=expected,
                                json_body={"revision": get_project()["revision"],
                                           "reason": "独立验收归档，保留历史与下载。"})

        def restore(account=owner):
            return decoded(account.call("POST", project_path + "/restore", json_body={
                "revision": get_project()["revision"],
            }))

        uploaded = decoded(owner.call("POST", "/assets", expected=(201,), data={
            "projectId": project_id, "name": "隔离模板测试盖板", "units": "mm", "upAxis": "Z",
        }, files={"file": (fixture.name, source, "application/octet-stream")}))
        asset_id = uploaded["id"]
        report["assetId"] = asset_id
        if args.queued_gate:
            job = decoded(owner.call("GET", "/jobs/" + uploaded["taskId"]))
            ensure(job["status"] == "QUEUED",
                   "Workers were not paused; cannot claim deterministic queued gate")
            response = archive(expected=(409,))
            ensure("任务" in response.json()["error"]["message"],
                   "Archive was not blocked by the actual queued analysis task")
            response = owner.call("DELETE", project_path, expected=(409,))
            ensure("任务" in response.json()["error"]["message"],
                   "Project deletion did not observe the queued-task gate")
            owner.call("POST", "/jobs/" + uploaded["taskId"] + "/cancel", expected=(204,))
            ensure(decoded(owner.call("GET", "/jobs/" + uploaded["taskId"]))["status"]
                   == "CANCELLED", "Owned queued analysis could not be cancelled")
            passed("actual_queued_analysis_blocks_archive_and_delete_until_cancelled")
            archive()
            restore()

            for index in range(3):
                revision = get_project()["revision"]
                barrier = Barrier(2)
                # Independent sessions avoid concurrent CSRF/cookie operations.
                second = client()
                second.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
                def new_probe():
                    barrier.wait()
                    return owner.call("POST", "/jobs", expected=(201, 409), json_body={
                        "type": "SYSTEM_PROBE",
                        "payload": {"projectId": project_id, "label": f"owned-race-{index}"},
                    })
                def new_archive():
                    barrier.wait()
                    return second.call("POST", project_path + "/archive", expected=(200, 409),
                                       json_body={"revision": revision, "reason": "排队任务竞争"})
                with ThreadPoolExecutor(max_workers=2) as pool:
                    first = pool.submit(new_probe)
                    other = pool.submit(new_archive)
                    task_response, archive_response = first.result(), other.result()
                ensure((task_response.status_code, archive_response.status_code)
                       in ((201, 409), (409, 200)),
                       "Archive/new-queued-task race did not serialize to exactly one winner")
                state = get_project()
                if task_response.status_code == 201:
                    task_id = decoded(task_response)["id"]
                    task = decoded(owner.call("GET", "/jobs/" + task_id))
                    ensure(state["status"] == "ACTIVE" and task["status"] == "QUEUED",
                           "An archived project contains newly queued work")
                    owner.call("POST", "/jobs/" + task_id + "/cancel", expected=(204,))
                    archive()
                ensure(get_project()["status"] == "ARCHIVED", "Race cleanup did not archive")
                restore()
                report.setdefault("queuedRaces", []).append({
                    "taskHttp": task_response.status_code,
                    "archiveHttp": archive_response.status_code,
                })
            passed("three_real_mysql_archive_and_new_task_races_have_exactly_one_winner")

            legacy = decoded(owner.call("POST", "/agent/plans", expected=(201,), json_body={
                "projectId": project_id, "assetVersionId": uploaded["currentVersionId"],
                "goal": "仅验证隔离项目的真实排队门禁；随后取消。",
                "analysisSummary": "人工测试摘要，不是网格实测或修复结果。",
            }))
            ensure(decoded(owner.call("GET", "/jobs/" + legacy["id"]))["status"] == "QUEUED",
                   "Legacy planner was not safely queued with Harness paused")
            response = archive(expected=(409,))
            ensure("任务" in response.json()["error"]["message"],
                   "Actual queued legacy task bypassed project archive gate")
            owner.call("POST", "/jobs/" + legacy["id"] + "/cancel", expected=(204,))
            archive()
            restore()
            passed("legacy_planner_is_project_bound_and_blocks_archive_while_queued")
            report["status"] = "PASS"
            return

        editor, reviewer, viewer, outsider = (
            people[name]["client"] for name in ("editor", "reviewer", "viewer", "outsider"))
        for label in ("editor", "reviewer", "viewer"):
            owner.call("PUT", project_path + "/members/" + people[label]["username"],
                       json_body={"role": label.upper()})
        asset, version = wait_analysis(owner, asset_id)
        version_id = version["id"]
        boundary = version["analysis"]["boundaryLoops"][0]["id"]
        report["versionId"] = version_id
        context_path = f"/assets/{asset_id}/versions/{version_id}"
        context = decoded(editor.call("PUT", context_path + "/context", json_body={
            "revision": 0, "selections": [{
                "boundaryLoopId": boundary, "role": "REPAIR", "name": "合成缺口",
                "note": "仅用于实际API验收。",
            }], "protectionNote": "保留全部观测几何。",
        }))
        context = decoded(editor.call("POST", context_path + "/references", json_body={
            "revision": context["revision"], "kind": "NOTE", "title": "独立测试依据",
            "description": "人工文本，不是测量精度或真实完整形状。",
        }))
        reference_id = context["references"][0]["id"]
        passed("isolated_roles_and_real_fixture_analysis_with_saved_context")

        other_project = decoded(owner.call("POST", "/projects", expected=(201,), json_body={
            "name": "模板跨项目验收 " + run_id,
        }))
        other_templates = "/projects/" + other_project["id"] + "/repair-templates"
        recipe = {"name": "Recipe " + run_id, "description": "模板分页搜索依据",
                  "goal": "基于本次实际边界分析修复，保留观测几何。",
                  "constraints": "正常开口保持开放；未知原貌不得声明还原。", "enabled": True}
        template = decoded(editor.call("POST", template_path, expected=(201,), json_body=recipe))
        template_id = template["id"]
        template_url = template_path + "/" + template_id
        initial_template = json.loads(json.dumps(template))
        ensure(template["revision"] == 1 and template["projectId"] == project_id,
               "Template did not start at project-bound revision 1")
        for account in (viewer, reviewer):
            account.call("GET", template_url)
            account.call("GET", template_url + "/revisions")
            account.call("POST", template_path, expected=(403,), json_body=recipe)
            account.call("PATCH", template_url, expected=(403,),
                         json_body={"revision": 1, "description": "forbidden"})
            account.call("DELETE", template_url + "?revision=1", expected=(403,))
        for suffix in ("", "/" + template_id, "/" + template_id + "/revisions"):
            outsider.call("GET", template_path + suffix, expected=(403, 404))
        outsider.call("POST", project_path + "/archive", expected=(403, 404),
                      json_body={"revision": get_project()["revision"]})
        for account in (editor, reviewer, viewer):
            account.call("POST", project_path + "/archive", expected=(403,),
                         json_body={"revision": get_project()["revision"]})
        passed("template_reads_and_writes_enforce_project_roles_and_outsider_isolation")

        second = decoded(owner.call("POST", template_path, expected=(201,), json_body={
            **recipe, "name": "Disabled " + run_id, "enabled": False,
        }))
        foreign = decoded(owner.call("POST", other_templates, expected=(201,), json_body=recipe))
        owner.call("GET", other_templates + "/" + template_id, expected=(404,))
        owner.call("GET", other_templates + "/" + template_id + "/revisions", expected=(404,))
        owner.call("PATCH", other_templates + "/" + template_id, expected=(404,),
                   json_body={"revision": 1, "description": "cross-project"})
        owner.call("DELETE", other_templates + "/" + template_id + "?revision=1", expected=(404,))
        owner.call("POST", template_path, expected=(409,),
                   json_body={**recipe, "name": "  " + recipe["name"].upper() + "  "})
        literal = decoded(owner.call("POST", template_path, expected=(201,), json_body={
            **recipe, "name": "literal%_" + run_id,
        }))
        search = decoded(viewer.call("GET", template_path + "?" + urllib.parse.urlencode(
            {"q": "%_", "page": 1, "size": 10})))
        ensure(search["total"] == 1 and search["items"][0]["id"] == literal["id"],
               "Template search treated literal percent/underscore as SQL wildcards")
        page1 = decoded(viewer.call("GET", template_path + "?page=1&size=1"))
        page2 = decoded(viewer.call("GET", template_path + "?page=2&size=1"))
        ensure(page1["total"] == 3 and len(page1["items"]) == len(page2["items"]) == 1
               and page1["items"][0]["id"] != page2["items"][0]["id"],
               "Template pagination omitted, repeated or miscounted results")
        disabled = decoded(viewer.call("GET", template_path + "?enabled=false"))
        ensure(disabled["total"] == 1 and disabled["items"][0]["id"] == second["id"],
               "Disabled-template filtering failed")
        ensure(decoded(viewer.call("GET", template_path + "?enabled=true"))["total"] == 2,
               "Enabled-template filtering failed")
        for query in ("?enabled=1", "?page=0", "?size=0", "?size=101"):
            viewer.call("GET", template_path + query, expected=(400,))
        passed("template_search_pagination_filters_case_unique_names_and_cross_project_binding")

        for body in (
            {**recipe, "name": ""}, {**recipe, "name": "x" * 81},
            {**recipe, "goal": ""}, {**recipe, "goal": "x" * 1601},
            {**recipe, "description": "x" * 501}, {**recipe, "constraints": "x" * 301},
            {**recipe, "enabled": "true"}, {**recipe, "enabled": 1},
            {**recipe, "revision": 1}, {**recipe, "assetId": asset_id},
            {**recipe, "boundaryLoopId": boundary}, {**recipe, "parameters": {}},
            {**recipe, "assumptionsConfirmed": True},
        ):
            editor.call("POST", template_path, expected=(400,), json_body=body)
        for body in (
            {}, {"revision": 1}, {"description": "missing revision"},
            *({"revision": value, "description": "invalid revision"}
              for value in (None, 0, -1, 1.0, "1", True, 2147483647)),
            {"revision": 1, "goal": None}, {"revision": 1, "unknown": "field"},
            {"revision": 1, "enabled": None},
        ):
            editor.call("PATCH", template_url, expected=(400,), json_body=body)
        for revision in ("0", "-1", "1.0", "true", "01", "2147483647"):
            editor.call("DELETE", template_url + "?revision=" + revision, expected=(400,))
        ensure(decoded(owner.call("GET", template_url)) == initial_template,
               "Rejected template payload mutated the actual template")
        passed("strict_template_text_boolean_revision_and_geometry_free_schema")

        template = decoded(editor.call("PATCH", template_url, json_body={
            "revision": 1, "goal": "人工修改后的文字起点，仍需真实分析和人工确认。",
        }))
        revision_two = json.loads(json.dumps(template))
        editor.call("PATCH", template_url, expected=(409,),
                    json_body={"revision": 1, "description": "stale"})
        barrier = Barrier(2)
        def update_template(account, description):
            barrier.wait()
            return account.call("PATCH", template_url, expected=(200, 409), json_body={
                "revision": 2, "description": description,
            })
        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(update_template, owner, "并发模板 A")
            last = pool.submit(update_template, editor, "并发模板 B")
            ensure(sorted((first.result().status_code, last.result().status_code)) == [200, 409],
                   "Concurrent template revisions did not yield exactly one winner")
        template = decoded(owner.call("GET", template_url))
        history = decoded(viewer.call("GET", template_url + "/revisions?size=10"))
        revisions = {item["revision"]: item for item in history["items"]}
        ensure(template["revision"] == 3 and history["total"] == 3
               and revisions[1] == initial_template and revisions[2] == revision_two,
               "Later template mutations rewrote immutable history")
        passed("template_revision_conflicts_concurrent_single_winner_and_immutable_history")

        def rejected_plan(body, expected):
            # Harness is operator-paused, so even an unexpected successful API
            # response cannot initiate a model call before the failure is reported.
            response = owner.call("POST", "/assets/" + asset_id + "/plans",
                                  expected=(*expected, 200, 201, 202), json_body=body)
            if response.status_code not in expected:
                created = decoded(response)
                report.setdefault("unexpectedCreatedPlans", []).append(created)
                if created.get("taskId"):
                    owner.call("POST", "/jobs/" + created["taskId"] + "/cancel", expected=(204,))
                raise Failure("Invalid template application unexpectedly created a queued plan")
        goal = "独立API验证文字起点；不自动批准或执行修复。"
        for body, expected in (
            ({"goal": goal, "templateId": template_id}, (400,)),
            ({"goal": goal, "templateRevision": 3}, (400,)),
        ):
            rejected_plan(body, expected)
        for value in (None, 0, -1, 1.0, "3", True):
            rejected_plan({"goal": goal, "templateId": template_id,
                           "templateRevision": value}, (400,))
        rejected_plan({"goal": goal, "templateId": template_id, "templateRevision": 2}, (409,))
        rejected_plan({"goal": goal, "templateId": second["id"], "templateRevision": 1}, (409,))
        rejected_plan({"goal": goal, "templateId": foreign["id"], "templateRevision": 1}, (404,))
        owner.call("DELETE", template_path + "/" + second["id"] + "?revision=1", expected=(204,))
        rejected_plan({"goal": goal, "templateId": second["id"], "templateRevision": 1}, (404,))
        passed("template_application_rejects_unpaired_invalid_stale_disabled_deleted_and_foreign_ids")

        plan = decoded(owner.call("POST", "/assets/" + asset_id + "/plans", expected=(201,),
                                  json_body={"goal": goal, "templateId": template_id,
                                             "templateRevision": template["revision"]}))
        plan_id, task_id = plan["id"], plan["taskId"]
        report.update(queuedContractPlanId=plan_id, queuedContractTaskId=task_id)
        plan = decoded(owner.call("GET", "/plans/" + plan_id))
        task = decoded(owner.call("GET", "/jobs/" + task_id))
        frozen = plan["templateSnapshot"]
        expected_snapshot = {key: value for key, value in template.items() if key != "deleted"}
        expected_snapshot["source"] = "PROJECT_TEMPLATE"
        ensure(task["status"] == "QUEUED" and frozen == task["templateSnapshot"] == expected_snapshot
               and plan["goal"] == goal,
               "Queued contract plan did not freeze template independently of final user goal")
        owner.call("POST", "/jobs/" + task_id + "/cancel", expected=(204,))
        ensure(decoded(owner.call("GET", "/jobs/" + task_id))["status"] == "CANCELLED",
               "Owned contract-only planning task was not cancelled")
        template = decoded(editor.call("PATCH", template_url, json_body={
            "revision": 3, "enabled": False, "description": "停用不改旧方案文字来源。",
        }))
        ensure(decoded(owner.call("GET", "/plans/" + plan_id))["templateSnapshot"] == frozen,
               "Disabling template rewrote the already frozen plan")
        owner.call("DELETE", template_url + "?revision=4", expected=(204,))
        owner.call("GET", template_url, expected=(404,))
        history = decoded(viewer.call("GET", template_url + "/revisions?size=10"))
        ensure(history["total"] == 5 and history["items"][0]["deleted"] is True
               and history["items"][-1] == initial_template,
               "Soft deletion erased or rewrote template revision history")
        ensure(decoded(viewer.call("GET", "/plans/" + plan_id))["templateSnapshot"] == frozen,
               "Deleted template lost its frozen plan provenance")
        template = decoded(editor.call("POST", template_path, expected=(201,), json_body={
            **recipe, "name": recipe["name"].upper(),
        }))
        ensure(template["id"] != template_id and template["revision"] == 1,
               "Soft-deleted name could not be reused as a genuinely new template")
        active_template_url = template_path + "/" + template["id"]
        passed("queued_only_template_snapshot_survives_edit_delete_and_name_reuse_without_model_call")

        # A live writer encodes the returned revision in its reference description.
        # Concurrent readers must never combine one revision with another reference.
        context = decoded(editor.call("GET", context_path + "/context"))
        context = decoded(editor.call("PATCH", context_path + "/references/" + reference_id,
                                      json_body={"revision": context["revision"],
                                                 "description": f"snapshot revision {context['revision'] + 1}"}))
        barrier = Barrier(2)
        def context_writer():
            revision = context["revision"]
            barrier.wait()
            for _ in range(8):
                changed = decoded(editor.call(
                    "PATCH", context_path + "/references/" + reference_id, json_body={
                        "revision": revision, "description": f"snapshot revision {revision + 1}",
                    }))
                revision = changed["revision"]
            return revision
        def context_reader():
            barrier.wait()
            observed = []
            for _ in range(16):
                bundle = decoded(viewer.call("GET", context_path + "/context"))
                reference = next(item for item in bundle["references"] if item["id"] == reference_id)
                ensure(bundle["revision"] == bundle["selectionContext"]["revision"]
                       and reference["description"] == f"snapshot revision {bundle['revision']}",
                       "Concurrent context GET mixed revisions with reference contents")
                observed.append(bundle["revision"])
            return observed
        with ThreadPoolExecutor(max_workers=2) as pool:
            writing, reading = pool.submit(context_writer), pool.submit(context_reader)
            final_revision, observed = writing.result(), reading.result()
        report["concurrentContextReads"] = {"count": len(observed), "finalRevision": final_revision}
        passed("concurrent_real_mysql_context_reads_are_consistent_and_do_not_deadlock")

        for value in (None, -1, 0.0, "0", True, 2147483647):
            owner.call("POST", project_path + "/archive", expected=(400,),
                       json_body={"revision": value})
        owner.call("POST", project_path + "/archive", expected=(400,), json_body={})
        owner.call("POST", project_path + "/archive", expected=(400,), json_body={
            "revision": get_project()["revision"], "reason": "x" * 501,
        })
        before_project = get_project()
        project = decoded(owner.call("PATCH", project_path, json_body={
            "description": "元数据修改应递增生命周期修订。",
        }))
        ensure(project["revision"] == before_project["revision"] + 1,
               "Project metadata change did not advance lifecycle revision")
        owner.call("POST", project_path + "/archive", expected=(409,), json_body={
            "revision": before_project["revision"],
        })
        project = decoded(archive())
        ensure(project["status"] == "ARCHIVED" and project["archivedBy"]
               == people["owner"]["username"] and project["archiveReason"]
               and project["archivedAt"], "Archive provenance metadata missing")
        owner.call("POST", project_path + "/archive", expected=(409,),
                   json_body={"revision": project["revision"]})
        for value in (None, -1, 1.0, "2", True):
            owner.call("POST", project_path + "/restore", expected=(400,),
                       json_body={"revision": value})
        owner.call("POST", project_path + "/restore", expected=(409,),
                   json_body={"revision": project["revision"] - 1})
        for account in (editor, reviewer, viewer):
            account.call("POST", project_path + "/restore", expected=(403,),
                         json_body={"revision": project["revision"]})
        outsider.call("POST", project_path + "/restore", expected=(403, 404),
                      json_body={"revision": project["revision"]})
        all_projects = decoded(viewer.call("GET", "/projects?" + urllib.parse.urlencode(
            {"q": run_id, "status": "ARCHIVED"})))
        ensure(any(item["id"] == project_id for item in all_projects),
               "Archived project is missing from authorized status-filtered search")
        ensure(not any(item["id"] == project_id for item in decoded(viewer.call(
            "GET", "/projects?status=ACTIVE"))), "Archived project appears in ACTIVE filter")
        owner.call("GET", "/projects?status=INVALID", expected=(400,))
        passed("project_archive_restore_validate_roles_revision_filters_and_provenance")

        context = decoded(owner.call("GET", context_path + "/context"))
        ensure(context["readOnly"] is True, "Archived version context is presented as writable")
        blocked_writes = [
            (owner, "PATCH", project_path, {"json_body": {"description": "blocked"}}),
            (owner, "DELETE", project_path, {}),
            (owner, "PATCH", "/assets/" + asset_id, {"json_body": {"name": "blocked"}}),
            (owner, "DELETE", "/assets/" + asset_id, {}),
            (editor, "POST", "/assets/" + asset_id + "/analyze", {}),
            (editor, "POST", "/assets/" + asset_id + "/plans", {"json_body": {"goal": goal}}),
            (editor, "POST", "/plans/" + plan_id + "/approve", {"json_body": {
                "assumptionsConfirmed": True, "parameters": {"boundaryLoopId": boundary}}}),
            (reviewer, "POST", "/assets/" + asset_id + "/decisions", {"json_body": {
                "candidateVersionId": version_id, "decision": "ADOPT", "note": "blocked"}}),
            (editor, "PUT", context_path + "/context", {"json_body": {
                "revision": context["revision"], "selections": [], "protectionNote": "blocked"}}),
            (editor, "POST", context_path + "/references", {"json_body": {
                "revision": context["revision"], "kind": "NOTE", "title": "blocked",
                "description": "blocked"}}),
            (editor, "PATCH", context_path + "/references/" + reference_id, {"json_body": {
                "revision": context["revision"], "title": "blocked"}}),
            (editor, "DELETE", context_path + "/references/" + reference_id
             + "?revision=" + str(context["revision"]), {}),
            (editor, "POST", template_path, {"json_body": {**recipe, "name": "blocked"}}),
            (editor, "PATCH", active_template_url, {"json_body": {
                "revision": template["revision"], "description": "blocked"}}),
            (editor, "DELETE", active_template_url + "?revision=" + str(template["revision"]), {}),
            (owner, "POST", "/jobs", {"json_body": {
                "type": "SYSTEM_PROBE", "payload": {"projectId": project_id}}}),
            (owner, "POST", "/agent/plans", {"json_body": {
                "projectId": project_id, "assetVersionId": version_id,
                "goal": goal, "analysisSummary": "人工摘要，归档中应拒绝。"}}),
            (owner, "POST", "/jobs/" + task_id + "/cancel", {}),
        ]
        for account, method, path, kwargs in blocked_writes:
            archived_rejection(account, method, path, **kwargs)
        for path, data in (
            ("/assets", {"projectId": project_id, "name": "blocked", "units": "mm", "upAxis": "Z"}),
            ("/assets/" + asset_id + "/versions", {"units": "mm", "upAxis": "Z"}),
        ):
            archived_rejection(editor, "POST", path, data=data,
                               files={"file": (fixture.name, source, "application/octet-stream")})
        archived_rejection(editor, "POST", context_path + "/references", data={
            "revision": str(context["revision"]), "title": "blocked image",
        }, files={"file": ("blocked.png", png(), "image/png")})
        ensure(decoded(owner.call("GET", context_path + "/context")) == context,
               "Archived write refusals mutated context/reference contents")
        report["archivedWritePathsVerified"] = len(blocked_writes) + 3
        passed("archived_content_gate_rejects_all_twenty_one_business_write_paths")

        stored = decoded(viewer.call("GET", "/assets/" + asset_id))
        original = next(file for item in stored["versions"] for file in item["files"]
                        if file["role"].lower() == "source")
        response = viewer.call("GET", original["contentUrl"].removeprefix("/api/v1"))
        ensure(hashlib.sha256(response.content).hexdigest() == original["sha256"]
               == hashlib.sha256(source).hexdigest(), "Archived source download changed bytes")
        viewer.call("GET", "/plans/" + plan_id)
        viewer.call("GET", "/jobs/" + task_id)
        viewer.call("GET", template_url + "/revisions")
        owner.call("DELETE", project_path + "/members/" + people["viewer"]["username"],
                   expected=(204,))
        viewer.call("GET", "/assets/" + asset_id, expected=(403, 404))
        viewer.call("GET", original["contentUrl"].removeprefix("/api/v1"), expected=(403, 404))
        owner.call("PUT", project_path + "/members/" + people["viewer"]["username"],
                   json_body={"role": "VIEWER"})
        viewer.call("GET", "/assets/" + asset_id)
        ensure(get_project()["revision"] == project["revision"],
               "Archived IAM change unexpectedly rewrote lifecycle revision")
        passed("archived_history_downloads_and_membership_revocation_still_work")

        restored = restore(admin)
        ensure(restored["status"] == "ACTIVE" and restored["revision"] == project["revision"] + 1
               and restored["archivedBy"] is None and restored["archivedAt"] is None,
               "Admin restore did not clear current archive state/provenance")
        template = decoded(editor.call("PATCH", active_template_url, json_body={
            "revision": template["revision"], "description": "恢复后可编辑。",
        }))
        editor.call("PATCH", "/assets/" + asset_id, json_body={"name": "恢复后可编辑的隔离模型"})
        context = decoded(editor.call("GET", context_path + "/context"))
        editor.call("PUT", context_path + "/context", json_body={
            "revision": context["revision"], "selections": context["selectionContext"]["selections"],
            "protectionNote": "恢复后重新保存保护说明。",
        })
        ensure(get_project()["status"] == "ACTIVE", "Restored project lost ACTIVE status")
        passed("administrator_restore_reenables_template_asset_and_context_writes")

        # Bounded actual MySQL races: archive and template editing share a project
        # lock; concurrent reads must complete without deadlock or mixed bundles.
        for index in range(3):
            project_revision = get_project()["revision"]
            template_revision = template["revision"]
            barrier = Barrier(3)
            def race_archive():
                barrier.wait()
                return owner.call("POST", project_path + "/archive", expected=(200,),
                                  json_body={"revision": project_revision, "reason": "并发验收"})
            def race_edit():
                barrier.wait()
                return editor.call("PATCH", active_template_url, expected=(200, 409), json_body={
                    "revision": template_revision, "description": f"归档竞争 {index}",
                })
            def race_read():
                barrier.wait()
                for _ in range(8):
                    bundle = decoded(viewer.call("GET", context_path + "/context"))
                    ensure(bundle["revision"] == bundle["selectionContext"]["revision"],
                           "Archive race mixed context revisions")
                return True
            with ThreadPoolExecutor(max_workers=3) as pool:
                archiving = pool.submit(race_archive)
                editing = pool.submit(race_edit)
                reading = pool.submit(race_read)
                archive_result, edit_result = archiving.result(), editing.result()
                ensure(reading.result(), "Concurrent context read did not finish")
            template = decoded(owner.call("GET", active_template_url))
            ensure(get_project()["status"] == "ARCHIVED"
                   and template["revision"] == template_revision
                   + (1 if edit_result.status_code == 200 else 0),
                   "Archive/template edit race leaked or lost a content write")
            archived_rejection(editor, "PATCH", active_template_url, json_body={
                "revision": template["revision"], "description": "late blocked edit",
            })
            report.setdefault("archiveTemplateRaces", []).append({
                "archiveHttp": archive_result.status_code,
                "editHttp": edit_result.status_code,
                "contextReads": 8,
            })
            restore()
        passed("three_real_archive_template_edit_races_and_context_reads_serialize_without_deadlock")

        audits = decoded(viewer.call("GET", "/audit?" + urllib.parse.urlencode({
            "projectId": project_id, "page": 1, "size": 100,
        })))
        actions = {item["actionName"] for item in audits["items"]}
        ensure({"PROJECT_ARCHIVED", "PROJECT_RESTORED", "REPAIR_TEMPLATE_CREATED",
                "REPAIR_TEMPLATE_UPDATED", "REPAIR_TEMPLATE_DELETED"} <= actions,
               "Project-scoped audit omitted real lifecycle/template history")
        outsider.call("GET", "/audit?projectId=" + project_id, expected=(403, 404))
        viewer.call("GET", "/audit", expected=(403,))
        # This separate project has only template history: deleting the last
        # active template cannot erase its immutable project provenance.
        history_project = decoded(owner.call("POST", "/projects", expected=(201,),
                                            json_body={"name": "模板历史保护 " + run_id}))
        history_path = "/projects/" + history_project["id"]
        historical_template = decoded(owner.call("POST", history_path + "/repair-templates",
                                                expected=(201,), json_body=recipe))
        owner.call("DELETE", history_path + "/repair-templates/"
                   + historical_template["id"] + "?revision=1", expected=(204,))
        owner.call("DELETE", history_path, expected=(409,))
        owner.call("GET", history_path + "/repair-templates/" + historical_template["id"]
                   + "/revisions")
        passed("project_scoped_audit_and_soft_deleted_template_history_remain_authorized")
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["error"] = str(error) if isinstance(error, Failure) else type(error).__name__
        raise
    finally:
        report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        for account in clients:
            account.close()
        print("Project/template API evidence: " + str(output), flush=True)


if __name__ == "__main__":
    main()
