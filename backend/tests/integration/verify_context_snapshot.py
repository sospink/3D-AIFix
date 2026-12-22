#!/usr/bin/env python3
"""Read-only business verification of an actual GUI-created plan and archived candidate."""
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

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from dev import environment  # noqa: E402


def payload_snapshot(payload):
    return {
        "assetVersionId": payload["assetVersionId"],
        "revision": payload["contextRevision"],
        "selectionContext": payload["selectionContext"],
        "references": payload["references"],
    }


def parse_obj(data):
    vertices, faces = [], []
    for line in data.decode("utf-8").splitlines():
        fields = line.split()
        if fields and fields[0] == "v":
            vertices.append(tuple(float(value) for value in fields[1:4]))
        elif fields and fields[0] == "f":
            faces.append(tuple(int(value.split("/")[0]) for value in fields[1:]))
    ensure(vertices and faces and all(len(face) == 3 for face in faces),
           "Expected actual nonempty triangular OBJ")
    return vertices, faces


def boundary_edges(faces):
    edges = Counter(tuple(sorted((face[index], face[(index + 1) % 3])))
                    for face in faces for index in range(3))
    return sum(count == 1 for count in edges.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--asset", required=True)
    parser.add_argument("--plan", required=True)
    parser.add_argument("--frozen-revision", type=int, required=True)
    parser.add_argument("--current-revision", type=int, required=True)
    parser.add_argument("--removed-image", required=True)
    args = parser.parse_args()
    config = environment()
    base = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    account = Client(base)
    output = ROOT / ".run/context-snapshot" / uuid.uuid4().hex[:10]
    output.mkdir(parents=True, exist_ok=True)
    report = {"source": "INDEPENDENT_READ_ONLY_GUI_RESULT_VERIFICATION",
              "businessWritesMade": False, "modelCallsMade": False,
              "assetId": args.asset, "planId": args.plan, "checks": [], "status": "RUNNING"}

    def passed(name):
        report["checks"].append({"name": name, "status": "PASS"})
        print("PASS " + name, flush=True)

    try:
        account.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        asset = decoded(account.call("GET", "/assets/" + args.asset))
        plan = decoded(account.call("GET", "/plans/" + args.plan))
        ensure(plan["assetId"] == asset["id"] and plan["status"] == "APPROVED",
               "Plan is not the actual approved asset plan")
        frozen = plan["contextSnapshot"]
        version = frozen["assetVersionId"]
        current = decoded(account.call(
            "GET", f"/assets/{args.asset}/versions/{version}/context"))
        ensure(frozen["revision"] == args.frozen_revision
               and current["revision"] == args.current_revision,
               "Expected independently observed revision separation is absent")
        ensure(len(frozen["references"]) == 3 and len(current["references"]) == 2,
               "Expected historical three/current two references are absent")
        ensure({item["kind"] for item in frozen["references"]} == {"IMAGE", "NOTE", "DIMENSION"},
               "Frozen plan does not contain all three genuine reference kinds")
        ensure({item["id"] for item in current["references"]}
               == {item["id"] for item in frozen["references"]} - {args.removed_image},
               "Current reference removal differs from actual historical snapshot")
        ensure(frozen["selectionContext"]["revision"] == args.frozen_revision
               and frozen["selectionContext"]["preserveObservedGeometry"] is True
               and any(item["role"] == "REPAIR"
                       for item in frozen["selectionContext"]["selections"]),
               "Frozen actual REPAIR selection/protection/revision missing")
        passed("approved_plan_freezes_original_selection_and_all_three_reference_kinds")

        planning = decoded(account.call("GET", "/jobs/" + plan["taskId"]))
        execution = decoded(account.call("GET", "/jobs/" + plan["repairTaskId"]))
        ensure(planning["status"] == execution["status"] == "COMPLETED",
               "Actual planning or repair task is not completed")
        ensure(planning["contextSnapshot"] == frozen == execution["contextSnapshot"],
               "Planning/execution task context differs from frozen plan")
        report.update(planningTaskId=plan["taskId"], repairTaskId=plan["repairTaskId"])
        passed("actual_completed_planning_and_execution_tasks_keep_identical_frozen_context")

        query = urllib.parse.urlencode({"projectId": asset["projectId"],
                                       "q": asset["name"], "page": 1, "size": 100})
        archives = decoded(account.call("GET", "/archives?" + query))["items"]
        archive = next(item for item in archives if item["assetId"] == asset["id"])
        manifest_response = account.call("GET", "/archives/" + archive["id"] + "/manifest")
        manifest = manifest_response.json()
        ensure(manifest["contextSnapshot"] == frozen
               and manifest["plan"]["contextSnapshot"] == frozen
               and payload_snapshot(manifest["execution"]["payload"]) == frozen
               and payload_snapshot(manifest["planningExecution"]["payload"]) == frozen,
               "Archive manifest reused live context or contains inconsistent snapshots")
        report["archiveId"] = archive["id"]
        report["frozenRevision"] = frozen["revision"]
        report["currentRevision"] = current["revision"]
        report["referenceIds"] = [item["id"] for item in frozen["references"]]
        passed("archive_manifest_remains_at_original_revision_after_current_reference_removal")

        removed = next(item for item in frozen["references"] if item["id"] == args.removed_image)
        ensure(removed["kind"] == "IMAGE" and removed["visualAnalysisPerformed"] is False,
               "Removed historical entry is not an unrecognized human-supplied image")
        image = account.call("GET", removed["file"]["contentUrl"].removeprefix("/api/v1"))
        image_hash = hashlib.sha256(image.content).hexdigest()
        ensure(image_hash == removed["file"]["sha256"]
               and len(image.content) == removed["file"]["byteSize"],
               "Removed historical image bytes or hash no longer match immutable snapshot")
        report["retainedImageSha256"] = image_hash
        passed("removed_current_image_remains_authorized_and_hash_identical_in_history")

        trace_root = Path(config.get("HARNESS_TRACE_ROOT", ".local/harness-traces"))
        if not trace_root.is_absolute():
            trace_root = ROOT / trace_root
        traces = list((trace_root / "sessions").glob(
            f"*/plan-{plan['taskId']}-*/session.v4.jsonl"))
        ensure(len(traces) == 1, "Actual plan has no unique original retained native v4 trace")
        ensure(traces[0].stat().st_size <= 16 * 1024 * 1024, "Trace exceeds bounded inspection size")
        events = [json.loads(line) for line in traces[0].read_text().splitlines() if line]
        calls = {item["data"]["callId"]: item["data"]["name"] for item in events
                 if item["type"] == "tool/call"}
        outputs = []
        for item in events:
            if item["type"] != "tool/result":
                continue
            message = item["data"]["message"]
            ensure(message.get("isError") is False, "Original native tool returned an error")
            if calls.get(message["toolCallId"]) != "get_asset_analysis":
                continue
            content = message["content"]
            text = content if isinstance(content, str) else "".join(
                block["text"] for block in content if block["type"] == "text")
            outputs.append(json.loads(text))
        ensure(len(outputs) == 1, "Native actual analysis tool output was not found")
        actual_tool = outputs[0]
        ensure(actual_tool["assetVersionId"] == version
               and actual_tool["selectionContext"] == frozen["selectionContext"],
               "Model-visible actual tool received incorrect version/selection context")
        actual_refs = {item["id"]: item for item in actual_tool["references"]}
        ensure(set(actual_refs) == {item["id"] for item in frozen["references"]},
               "Model-visible native tool did not receive all three frozen references")
        for original in frozen["references"]:
            actual = actual_refs[original["id"]]
            ensure(actual["assetVersionId"] == version
                   and actual["evidenceSource"] == "USER_PROVIDED_REFERENCE"
                   and actual["visualAnalysisPerformed"] is False
                   and actual["description"] == original["description"]
                   and actual["dimensions"] == original["dimensions"],
                   "Actual native tool confused user declarations with measured/visual evidence")
            if original["kind"] == "IMAGE":
                ensure(actual["file"]["sha256"] == original["file"]["sha256"]
                       and actual["file"]["id"] == original["file"]["id"],
                       "Actual native tool image metadata differs from saved reference")
        encoded = json.dumps(actual_tool)
        ensure("contentUrl" not in encoded and "data:image" not in encoded
               and "image_url" not in encoded, "Text-only model received image URLs/bytes")
        request_context = next(item["data"] for item in events if item["type"] == "request/context")
        report["actualModel"] = request_context["model"]
        report["nativeTrace"] = str(traces[0].relative_to(ROOT))
        report["nativeTraceSha256"] = hashlib.sha256(traces[0].read_bytes()).hexdigest()
        passed("original_native_tool_result_contains_real_selection_and_three_reference_metadata")

        candidate = next(item for item in asset["versions"]
                         if item.get("taskId") == plan["repairTaskId"] and item["kind"] == "CANDIDATE")
        input_version = next(item for item in asset["versions"] if item["id"] == version)
        input_file = next(item for item in input_version["files"]
                          if item["role"].lower() == "canonical")
        candidate_file = next(item for item in candidate["files"]
                              if item["role"].lower() == "candidate")
        input_bytes = account.call("GET", input_file["contentUrl"].removeprefix("/api/v1")).content
        candidate_bytes = account.call(
            "GET", candidate_file["contentUrl"].removeprefix("/api/v1")).content
        ensure(hashlib.sha256(input_bytes).hexdigest() == input_file["sha256"]
               and hashlib.sha256(candidate_bytes).hexdigest() == candidate_file["sha256"],
               "Actual downloaded model differs from registered file hash")
        vertices, faces = parse_obj(input_bytes)
        repaired_vertices, repaired_faces = parse_obj(candidate_bytes)
        ensure(len(repaired_vertices) >= len(vertices), "Candidate removed observed vertices")
        max_delta = max(math.dist(first, second)
                        for first, second in zip(vertices, repaired_vertices))
        ensure(max_delta <= 1e-8 and not (Counter(faces) - Counter(repaired_faces)),
               "Independent downloaded mesh check found lost/moved observed geometry")
        before_boundary, after_boundary = boundary_edges(faces), boundary_edges(repaired_faces)
        quality = candidate["quality"]
        ensure(len(repaired_faces) > len(faces) and after_boundary < before_boundary
               and quality["before"]["faceCount"] == len(faces)
               and quality["after"]["faceCount"] == len(repaired_faces)
               and quality["hasGroundTruth"] is False
               and quality["shapeAccuracy"] == "NOT_EVALUATED",
               "Actual candidate or independent quality boundary is inconsistent")
        report["geometry"] = {
            "inputFaces": len(faces), "candidateFaces": len(repaired_faces),
            "addedFaces": len(repaired_faces) - len(faces),
            "inputBoundaryEdges": before_boundary, "candidateBoundaryEdges": after_boundary,
            "observedVertexMaxDeltaMm": max_delta, "hasGroundTruth": False,
            "shapeAccuracy": "NOT_EVALUATED",
        }
        report["candidateVersionId"] = candidate["id"]
        passed("independent_downloaded_obj_preserves_observed_geometry_and_reduces_boundary")
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["error"] = str(error) if isinstance(error, Failure) else type(error).__name__
        raise
    finally:
        report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        account.close()
        print("Read-only snapshot evidence: " + str(output), flush=True)


if __name__ == "__main__":
    main()
