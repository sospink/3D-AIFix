#!/usr/bin/env python3
"""Read-only verification of an actual UI template/repair/project-lifecycle flow."""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import sys
import time
import urllib.parse
import uuid

from negative_api import Client, Failure, decoded, ensure
from verify_context_snapshot import boundary_edges, parse_obj

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from dev import environment  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--asset", required=True)
    parser.add_argument("--plan", required=True)
    parser.add_argument("--frozen-revision", type=int, required=True)
    parser.add_argument("--current-revision", type=int, required=True)
    args = parser.parse_args()
    config = environment()
    base = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    account = Client(base)
    output = ROOT / ".run/template-snapshot" / uuid.uuid4().hex[:10]
    output.mkdir(parents=True, exist_ok=True)
    report = {"source": "INDEPENDENT_READ_ONLY_REAL_TEMPLATE_FLOW",
              "businessWritesMade": False, "modelCallsMade": False,
              "assetId": args.asset, "planId": args.plan, "checks": [], "status": "RUNNING"}

    def passed(name):
        report["checks"].append({"name": name, "status": "PASS"})
        print("PASS " + name, flush=True)

    try:
        account.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        asset = decoded(account.call("GET", "/assets/" + args.asset))
        project_id = asset["projectId"]
        plan = decoded(account.call("GET", "/plans/" + args.plan))
        frozen = plan["templateSnapshot"]
        ensure(plan["assetId"] == asset["id"] and plan["status"] == "APPROVED"
               and frozen["projectId"] == project_id
               and frozen["revision"] == args.frozen_revision
               and frozen["source"] == "PROJECT_TEMPLATE",
               "Actual approved plan lacks its original project-template provenance")
        ensure(set(frozen) <= {
            "id", "projectId", "name", "description", "goal", "constraints", "enabled",
            "revision", "createdBy", "createdAt", "updatedBy", "updatedAt", "source",
        }, "Template snapshot contains geometry bindings or execution permissions")
        template_path = f"/projects/{project_id}/repair-templates/{frozen['id']}"
        current = decoded(account.call("GET", template_path))
        ensure(current["revision"] == args.current_revision and current["enabled"] is False
               and frozen["enabled"] is True,
               "Current disabled template revision is not separated from original enabled snapshot")
        history = decoded(account.call("GET", template_path + "/revisions?size=100"))
        original = next(item for item in history["items"]
                        if item["revision"] == args.frozen_revision)
        expected = {key: value for key, value in original.items() if key != "deleted"}
        expected["source"] = "PROJECT_TEMPLATE"
        ensure(expected == frozen, "Original immutable template history differs from plan snapshot")
        report.update(projectId=project_id, templateId=frozen["id"],
                      frozenTemplateRevision=frozen["revision"],
                      currentTemplateRevision=current["revision"])
        passed("approved_plan_retains_enabled_template_revision_despite_later_disabling")

        planning = decoded(account.call("GET", "/jobs/" + plan["taskId"]))
        execution = decoded(account.call("GET", "/jobs/" + plan["repairTaskId"]))
        ensure(planning["status"] == execution["status"] == "COMPLETED"
               and planning["templateSnapshot"] == frozen == execution["templateSnapshot"],
               "Actual planning/execution task lost or rewrote template provenance")
        ensure(plan["draft"]["requiresHumanConfirmation"] is True
               and plan["draft"]["strategy"] != "manual_review",
               "Actual model planning did not yield a human-confirmed executable strategy")
        report.update(planningTaskId=plan["taskId"], repairTaskId=plan["repairTaskId"],
                      actualStrategy=plan["draft"]["strategy"])
        passed("actual_completed_model_plan_and_cpu_execution_share_original_template_snapshot")

        query = urllib.parse.urlencode({"projectId": project_id, "q": asset["name"],
                                       "page": 1, "size": 100})
        archives = decoded(account.call("GET", "/archives?" + query))["items"]
        archive = next(item for item in archives if item["assetId"] == asset["id"])
        manifest = account.call("GET", "/archives/" + archive["id"] + "/manifest").json()
        ensure(manifest["templateSnapshot"] == frozen
               and manifest["plan"]["templateSnapshot"] == frozen
               and manifest["planningExecution"]["payload"]["templateSnapshot"] == frozen
               and manifest["execution"]["payload"]["templateSnapshot"] == frozen,
               "Archive manifest template provenance differs across workflow snapshots")
        ensure(manifest["plan"]["goal"] == plan["goal"]
               and manifest["execution"]["payload"]["planId"] == plan["id"],
               "Actual edited goal or approved-plan association changed in archive")
        report["archiveId"] = archive["id"]
        passed("adopted_archive_keeps_template_snapshot_and_actual_user_goal_immutable")

        audit_query = urllib.parse.urlencode({"projectId": project_id, "page": 1, "size": 100})
        audits = decoded(account.call("GET", "/audit?" + audit_query))["items"]
        actions = {item["actionName"] for item in audits}
        ensure({"PROJECT_ARCHIVED", "PROJECT_RESTORED", "REPAIR_TEMPLATE_CREATED",
                "REPAIR_TEMPLATE_UPDATED", "PLAN_APPROVED_AND_SUBMITTED", "CANDIDATE_ADOPT"}
               <= actions, "Actual project audit is missing a lifecycle/template/repair step")
        report["projectStatus"] = decoded(account.call("GET", "/projects/" + project_id))["status"]
        passed("real_audit_confirms_project_archive_restore_and_adopted_repair")

        trace_root = Path(config.get("HARNESS_TRACE_ROOT", ".local/harness-traces"))
        if not trace_root.is_absolute():
            trace_root = ROOT / trace_root
        traces = list((trace_root / "sessions").glob(
            f"*/plan-{plan['taskId']}-*/session.v4.jsonl"))
        ensure(len(traces) == 1 and traces[0].stat().st_size <= 16 * 1024 * 1024,
               "Actual model task lacks one bounded retained original v4 trace")
        events = [json.loads(line) for line in traces[0].read_text().splitlines() if line]
        model_context = next(event["data"] for event in events if event["type"] == "request/context")
        calls = {event["data"]["callId"]: event["data"]["name"] for event in events
                 if event["type"] == "tool/call"}
        tool_outputs = []
        for event in events:
            if event["type"] != "tool/result":
                continue
            message = event["data"]["message"]
            ensure(message.get("isError") is False, "Actual model tool failed")
            content = message["content"]
            text = content if isinstance(content, str) else "".join(
                item["text"] for item in content if item["type"] == "text")
            parsed_output = json.loads(text)
            ensure("templateSnapshot" not in parsed_output,
                   "Java-only template metadata leaked into the strict model-tool protocol")
            if calls.get(message["toolCallId"]) == "get_asset_analysis":
                tool_outputs.append(parsed_output)
        ensure(len(tool_outputs) == 1
               and tool_outputs[0]["assetVersionId"] == plan["assetVersionId"]
               and tool_outputs[0]["evidenceSource"] == "MESH_ANALYSIS",
               "Actual model did not inspect the current input's genuine mesh analysis")
        report.update(actualModel=model_context["model"],
                      nativeTrace=str(traces[0].relative_to(ROOT)),
                      nativeTraceSha256=hashlib.sha256(traces[0].read_bytes()).hexdigest())
        passed("original_native_trace_reads_real_mesh_without_template_geometry_or_approval")

        candidate = next(item for item in asset["versions"]
                         if item.get("taskId") == plan["repairTaskId"] and item["kind"] == "CANDIDATE")
        ensure(candidate["status"] == "ADOPTED", "Actual candidate has not been adopted")
        input_version = next(item for item in asset["versions"] if item["id"] == plan["assetVersionId"])
        input_file = next(item for item in input_version["files"] if item["role"].lower() == "canonical")
        result_file = next(item for item in candidate["files"] if item["role"].lower() == "candidate")
        input_bytes = account.call("GET", input_file["contentUrl"].removeprefix("/api/v1")).content
        result_bytes = account.call("GET", result_file["contentUrl"].removeprefix("/api/v1")).content
        ensure(hashlib.sha256(input_bytes).hexdigest() == input_file["sha256"]
               and hashlib.sha256(result_bytes).hexdigest() == result_file["sha256"],
               "Actual downloaded mesh hash does not match persisted artifact")
        vertices, faces = parse_obj(input_bytes)
        result_vertices, result_faces = parse_obj(result_bytes)
        ensure(len(result_vertices) >= len(vertices), "Candidate lost observed vertices")
        maximum_delta = max(math.dist(first, second)
                            for first, second in zip(vertices, result_vertices))
        ensure(maximum_delta <= 1e-8 and not (Counter(faces) - Counter(result_faces)),
               "Independent result geometry moved/lost observed input")
        before, after = boundary_edges(faces), boundary_edges(result_faces)
        quality = candidate["quality"]
        ensure(len(result_faces) > len(faces) and after < before
               and quality["before"]["faceCount"] == len(faces)
               and quality["after"]["faceCount"] == len(result_faces)
               and quality["hasGroundTruth"] is False
               and quality["shapeAccuracy"] == "NOT_EVALUATED",
               "Actual result topology or no-ground-truth limitation differs from quality record")
        report["geometry"] = {
            "inputFaces": len(faces), "candidateFaces": len(result_faces),
            "addedFaces": len(result_faces) - len(faces),
            "inputBoundaryEdges": before, "candidateBoundaryEdges": after,
            "observedVerticesMaxDeltaMm": maximum_delta,
            "hasGroundTruth": False, "shapeAccuracy": "NOT_EVALUATED",
        }
        report["candidateVersionId"] = candidate["id"]
        passed("independent_downloaded_geometry_preserves_input_and_adds_actual_repair")
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["error"] = str(error) if isinstance(error, Failure) else type(error).__name__
        raise
    finally:
        report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        account.close()
        print("Read-only template snapshot evidence: " + str(output), flush=True)


if __name__ == "__main__":
    main()
