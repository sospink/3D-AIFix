#!/usr/bin/env python3
"""Real isolated P1 workflow, resumable by saved IDs and capped at two AI requests.

Prepare inputs separately, then explicitly run after API/Worker restart:
  ai/worker/.venv/bin/python backend/scripts/presentation/p1_validation_inputs.py
  ai/worker/.venv/bin/python backend/tests/integration/p1_workflow.py --execute

Uses existing formal accounts; never creates users, adopts candidates, touches
the three presentation assets, resets a database or deletes objects. The root
operator performs exact-ID cleanup after inspecting this report.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys
import time
from urllib.parse import urlencode
import uuid

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from acceptance import AcceptanceError, Session, require  # noqa: E402
from dev import environment  # noqa: E402

OUTPUT = ROOT / ".run/p1-20261207"
REPORT = OUTPUT / "report.json"
FORMAL = {"owner": "project_manager", "editor": "model_operator",
          "reviewer": "quality_reviewer", "viewer": "asset_viewer"}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def now():
    return datetime.now(timezone.utc).isoformat()


class Workflow:
    def __init__(self, timeout):
        self.timeout = timeout
        self.inputs = json.loads((OUTPUT / "inputs.json").read_text())
        self.report = json.loads(REPORT.read_text()) if REPORT.exists() else {
            "runId": uuid.uuid4().hex[:10], "status": "PREPARED", "createdAt": now(),
            "source": "REAL_LOCAL_P1_API", "checks": [], "assets": {}, "actions": {},
            "plans": {}, "aiRequestsIssued": 0, "scope": {
                "createsUsers": False, "adoptsCandidates": False, "sendsChainTransactions": False,
                "modifiesPresentationAssets": False, "cleanupByExactIdsOnly": True,
            },
        }
        require(not self.report.get("cleaned"), "This QA run was cleaned; preserve its report.")
        self.clients = {}
        self.save()

    def save(self):
        OUTPUT.mkdir(parents=True, exist_ok=True)
        temporary = REPORT.with_suffix(".tmp")
        temporary.write_text(json.dumps(self.report, ensure_ascii=False, indent=2) + "\n")
        temporary.replace(REPORT)

    def passed(self, name, **evidence):
        previous = next((check for check in self.report["checks"] if check["name"] == name), None)
        value = {"name": name, "status": "PASS", **evidence}
        if previous is None:
            self.report["checks"].append(value)
        else:
            previous.update(value)
        self.save()
        print("PASS " + name, flush=True)

    def wait(self, read, ready, label):
        deadline = time.monotonic() + self.timeout
        while time.monotonic() < deadline:
            value = read()
            if value.get("status") in ("FAILED", "CANCELLED"):
                raise AcceptanceError(label + ": " + value["status"] + " " + str(value.get("errorCode", "")))
            if ready(value):
                return value
            time.sleep(1)
        raise AcceptanceError(label + " timed out; resume uses recorded IDs, never a new AI request")

    def login(self):
        env = environment()
        base = env.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
        password = env.get("P1_ACCOUNT_PASSWORD", env["APP_ADMIN_PASSWORD"])
        for role, username in {"admin": env["APP_ADMIN_USERNAME"], **FORMAL}.items():
            client = Session(base)
            identity = client.login(username, password)
            require(identity["authenticated"] and identity["username"] == username, "Formal account login failed")
            self.clients[role] = client
        self.report["accounts"] = {role: env["APP_ADMIN_USERNAME"] if role == "admin" else FORMAL[role]
                                   for role in self.clients}
        self.passed("five_existing_formal_accounts_login")

    def prepare_project(self):
        owner = self.clients["owner"]
        name = "P1流程核查 " + self.report["runId"]
        if not self.report.get("projectId"):
            matches = [project for project in owner.request("/projects") if project["name"] == name]
            require(len(matches) <= 1, "Ambiguous isolated QA project")
            project = matches[0] if matches else owner.request("/projects", "POST", {
                "name": name, "description": "隔离生成输入，用于资源包、工作版本、多轮修复与过滤核查；不采用归档。",
            }, expected=(200, 201))
            self.report["projectId"] = project["id"]
            self.save()
        project_id = self.report["projectId"]
        project = next((item for item in owner.request("/projects") if item["id"] == project_id), None)
        require(project and project["name"] == name, "Recorded project missing or scope changed")
        for role in ("editor", "reviewer", "viewer"):
            owner.request(f"/projects/{project_id}/members/{FORMAL[role]}", "PUT",
                          {"role": role.upper()}, expected=(200, 201, 204))
        self.passed("isolated_project_with_existing_role_grants", projectId=project_id)

    def detail(self, asset_id):
        result = self.clients["editor"].request("/assets/" + asset_id)
        require(result["projectId"] == self.report["projectId"], "Asset escaped isolated QA project")
        self.report.setdefault("resourceIds", {})[asset_id] = {
            "assetId": asset_id,
            "versionIds": [version["id"] for version in result.get("versions", [])],
            "fileIds": [file["id"] for version in result.get("versions", []) for file in version["files"]],
            "taskIds": [task["id"] for task in result.get("tasks", [])],
            "planIds": [plan["id"] for plan in result.get("plans", [])],
        }
        self.save()
        return result

    def upload(self, key, source_type):
        state = self.report["assets"].setdefault(key, {})
        metadata = self.inputs[key]
        file = ROOT / metadata["path"]
        raw = file.read_bytes()
        require(sha(raw) == metadata["sha256"], "Prepared P1 input changed")
        require(not state.get("inputSha256") or state["inputSha256"] == sha(raw), "Recorded source changed")
        state["inputSha256"] = sha(raw)
        if state.get("assetId"):
            return self.detail(state["assetId"])
        operator = self.clients["editor"]
        body = {
            "projectId": self.report["projectId"],
            "name": "P1生成输入 · " + key + " · " + self.report["runId"],
            "filename": file.name, "sizeBytes": len(raw), "sha256": sha(raw),
            "units": metadata["units"], "upAxis": metadata["upAxis"], "sourceType": source_type,
            "idempotencyKey": uuid.uuid5(uuid.NAMESPACE_URL, self.report["runId"] + key + sha(raw)).hex,
        }
        session = operator.request("/upload-sessions", "POST", body, expected=(200, 201))
        state["uploadSessionId"] = session["id"]
        self.save()
        if session["status"] == "COMPLETED":
            require(session.get("assetId"), "Completed upload missing asset")
            state["assetId"] = session["assetId"]
            self.save()
            return self.detail(state["assetId"])
        received = {chunk["index"] for chunk in session["uploadedChunks"]}
        for index in range(session["chunkCount"]):
            if index in received:
                continue
            chunk = raw[index * session["chunkSizeBytes"]:(index + 1) * session["chunkSizeBytes"]]
            temporary = OUTPUT / (key + "-upload-chunk.bin")
            temporary.write_bytes(chunk)
            try:
                operator.request(f"/upload-sessions/{session['id']}/chunks/{index}", "PUT",
                                 multipart=({"sha256": sha(chunk)}, temporary))
            finally:
                temporary.unlink(missing_ok=True)
        uploaded = operator.request(f"/upload-sessions/{session['id']}/complete", "POST", {},
                                    expected=(200, 201, 202))
        state["assetId"] = uploaded["id"]
        self.save()
        return self.detail(state["assetId"])

    def analysis(self, asset_id, action=None):
        if action:
            task = self.wait(lambda: self.clients["editor"].request("/jobs/" + action["taskId"]),
                             lambda value: value["status"] == "COMPLETED", "derived mesh analysis")
            self.report.setdefault("completedTasks", {})[task["id"]] = task
            self.save()
        detail = self.wait(lambda: self.detail(asset_id), lambda value: any(
            version["id"] == value["currentVersionId"] and version.get("analysis")
            for version in value["versions"]), "current mesh analysis")
        return next(version for version in detail["versions"] if version["id"] == detail["currentVersionId"])

    def derive(self, name, asset_id, source_id, operation, preprocessing=None):
        state = self.report["actions"].get(name)
        if state is None:
            body = {"sourceVersionId": source_id, "expectedCurrentVersionId": self.detail(asset_id)["currentVersionId"],
                    "operation": operation, "requestId": str(uuid.uuid4())}
            if preprocessing is not None:
                body["preprocessing"] = preprocessing
            state = {"assetId": asset_id, "body": body}
            self.report["actions"][name] = state
            self.save()
        require(state["assetId"] == asset_id and state["body"]["sourceVersionId"] == source_id,
                "Recorded working-version action scope differs")
        if not state.get("response"):
            state["response"] = self.clients["editor"].request(
                f"/assets/{asset_id}/working-versions", "POST", state["body"], expected=(201,))
            self.save()
        response = state["response"]
        if not state.get("outputVersionId"):
            task = self.wait(lambda: self.clients["editor"].request("/jobs/" + response["taskId"]),
                             lambda value: value["status"] == "COMPLETED", "working-version task")
            detail = self.detail(asset_id)
            output_id = (task.get("result") or {}).get("outputVersionId")
            if not output_id:
                output_id = next((version["id"] for version in detail["versions"]
                                  if version.get("analysis") and version.get("sourceVersionId") == response["id"]), None)
            require(output_id, "Derived analysis output version missing")
            state["outputVersionId"] = output_id
            self.report.setdefault("completedTasks", {})[task["id"]] = task
            self.save()
        detail = self.detail(asset_id)
        return next(version for version in detail["versions"] if version["id"] == state["outputVersionId"])

    def freeze(self, asset_id, version, name):
        snapshot = self.report.setdefault("frozenFiles", {}).setdefault(name, {})
        for file in version["files"]:
            raw = self.clients["editor"].request("/files/" + file["id"] + "/content", binary=True)
            require(sha(raw) == file["sha256"], "Registered file hash differs from bytes")
            if file["id"] in snapshot:
                require(snapshot[file["id"]]["sha256"] == sha(raw), "Immutable historical bytes changed")
            snapshot[file["id"]] = {"sha256": sha(raw), "versionId": version["id"],
                                    "assetId": asset_id, "role": file["role"], "bytes": len(raw)}
        self.save()

    def check_frozen(self):
        total = 0
        for group in self.report.get("frozenFiles", {}).values():
            for file_id, entry in group.items():
                data = self.clients["editor"].request("/files/" + file_id + "/content", binary=True)
                require(sha(data) == entry["sha256"], "History rewritten during working-version derivation")
                total += 1
        self.passed("historical_input_candidate_hashes_unchanged", checkedFiles=total)

    def repair(self, name, asset_id, version):
        state = self.report["plans"].setdefault(name, {})
        loops = version["analysis"]["boundaryLoops"]
        target = sorted(loops, key=lambda loop: tuple(loop["center"]))[0]["id"]
        if not state.get("contextSaved"):
            require(not state.get("requestIssued"), "Context must not change after an AI request")
            path = f"/assets/{asset_id}/versions/{version['id']}/context"
            context = self.clients["editor"].request(path)
            self.clients["editor"].request(path, "PUT", {
                "revision": context["revision"],
                "selections": [{"boundaryLoopId": target, "role": "REPAIR",
                                "name": "本轮唯一目标缺孔", "note": "只修当前目标，另一个孔留待后续工作版本处理。"}],
                "protectionNote": "保留当前工作输入所有观测几何和材质。由设计生成，不声明扫描噪声或原貌精度。",
            })
            state.update(contextSaved=True, boundaryLoopId=target, inputVersionId=version["id"])
            self.save()
        require(state["inputVersionId"] == version["id"], "Repair attempt input changed")
        goal = (f"[P1:{self.report['runId']}:{name}] 本轮只修已保存为REPAIR的{target}。"
                "此为设计生成板壳的平面缺面，不是容器功能开口。只在边界平面拟合通过时"
                "使用planar_patch_v1；若存在另一孔，请保留它供下一工作版本继续处理。"
                "保留全部观测几何和两种材质；补片纹理只视为邻域推断，不恢复实物原貌。")
        if not state.get("planId") and state.get("requestIssued"):
            # An interrupted POST is an unknown paid-call outcome. Reconcile its
            # exact goal and version; never silently send another AI request.
            matches = [plan for plan in self.detail(asset_id).get("plans", [])
                       if plan.get("goal") == goal and plan.get("assetVersionId") == version["id"]]
            require(len(matches) == 1, "AI POST outcome unconfirmed; inspect recorded task before resuming")
            state["planId"] = matches[0]["id"]
            self.save()
        if not state.get("planId"):
            require(self.report["aiRequestsIssued"] < 2, "Two-AI-request budget exhausted")
            state["requestIssued"] = True
            state["goal"] = goal
            self.report["aiRequestsIssued"] += 1
            self.save()
            plan = self.clients["editor"].request("/assets/" + asset_id + "/plans", "POST",
                                                  {"goal": goal}, expected=(200, 201, 202))
            state["planId"] = plan["id"]
            self.save()
        plan = self.wait(lambda: self.clients["editor"].request("/plans/" + state["planId"]),
                         lambda value: bool(value.get("draft")), "real AI planning " + name)
        draft = plan["draft"]
        require(draft["strategy"] == "planar_patch_v1" and draft["requiresHumanConfirmation"],
                "Planner did not select a justified planar method")
        if not state.get("taskId"):
            approval = {"assumptionsConfirmed": True, "parameters": {"boundaryLoopId": target}}
            task = self.clients["editor"].request("/plans/" + state["planId"] + "/approve",
                                                  "POST", approval, expected=(200, 201, 202))
            state["taskId"] = task["id"]
            self.save()
        task = self.wait(lambda: self.clients["editor"].request("/jobs/" + state["taskId"]),
                         lambda value: value["status"] == "COMPLETED", "actual planar repair " + name)
        self.report.setdefault("completedTasks", {})[task["id"]] = task
        detail = self.detail(asset_id)
        candidate = next((version for version in detail["versions"]
                          if version["kind"] == "CANDIDATE" and version.get("taskId") == task["id"]), None)
        if candidate is None:
            output_id = (task.get("result") or {}).get("outputVersionId")
            candidate = next((version for version in detail["versions"] if version["id"] == output_id), None)
        require(candidate, "Actual repair did not publish a candidate")
        quality = candidate["quality"]
        require(quality["checksPassed"] and quality["observedFacesPreserved"]
                and quality["observedVerticesMaxDeltaMm"] == 0, "Repair quality checks failed")
        require(quality.get("appearance", {}).get("texturesPreserved"), "Candidate lost material textures")
        state.update(candidateVersionId=candidate["id"], status="PASS")
        self.save()
        self.freeze(asset_id, candidate, name)
        return candidate

    def filters(self, main_id, hierarchy_id, phase):
        client, project_id = self.clients["editor"], self.report["projectId"]

        def query(**values):
            return "/assets?" + urlencode({"projectId": project_id, "size": 1, **values})

        first = client.request(query(page=1))
        second = client.request(query(page=2))
        require(first["total"] == second["total"] == 2, "Isolated pagination total differs")
        require({first["items"][0]["id"], second["items"][0]["id"]} == {main_id, hierarchy_id},
                "Cross-page identities lost or duplicated")
        local = client.request(query(source="LOCAL_IMPORT"))
        scan = client.request(query(source="SCAN"))
        require(local["total"] == 1 and local["items"][0]["id"] == main_id, "LOCAL_IMPORT filter failed")
        require(scan["total"] == 1 and scan["items"][0]["id"] == hierarchy_id, "SCAN filter failed")
        boundary = client.request(query(stage="boundary_pending"))
        review = client.request(query(stage="review_pending"))
        if phase == "review":
            require(review["total"] == 1 and review["items"][0]["id"] == main_id, "Review stage filter failed")
            require(boundary["total"] == 1 and boundary["items"][0]["id"] == hierarchy_id, "Boundary stage filter failed")
        else:
            require(boundary["total"] == 2 and review["total"] == 0, "Restored input kept a stale review stage")
        self.passed("server_source_stage_filters_and_size_one_pagination_" + phase)

    def run(self):
        self.report["status"] = "RUNNING"
        self.save()
        self.login()
        self.prepare_project()
        main = self.upload("zip", "LOCAL_IMPORT")
        main_id = main["id"]
        initial_state = self.report["assets"]["zip"]
        if not initial_state.get("initialVersionId"):
            initial = self.analysis(main_id)
            initial_state["initialVersionId"] = initial["id"]
            self.save()
        initial = next(version for version in self.detail(main_id)["versions"]
                       if version["id"] == initial_state["initialVersionId"])
        analysis = initial["analysis"]
        require(analysis["connectedComponents"] == 2 and len(analysis["boundaryLoops"]) == 2,
                "ZIP did not produce two components and two holes")
        require(analysis["source"]["texturesPreserved"], "ZIP textures lost")
        self.freeze(main_id, initial, "initial_zip_canonical")
        self.passed("zip_chunk_upload_cm_z_to_mm_y_two_materials_two_holes_island")
        prepared = self.derive("prepare", main_id, initial["id"], "PREPROCESS",
                               {"keepLargestComponent": True})
        prepared_analysis = prepared["analysis"]
        require(prepared_analysis["connectedComponents"] == 1 and len(prepared_analysis["boundaryLoops"]) == 2,
                "Explicit component removal changed repair holes")
        require(prepared_analysis["preprocessing"]["removedFaceCount"] == 4,
                "Small generated island was not measured as four removed faces")
        self.freeze(main_id, prepared, "prepared_working_input")
        self.passed("explicit_preprocessing_largest_component_and_texture_preservation",
                    preprocessing=prepared_analysis["preprocessing"])
        hierarchy = self.upload("hierarchy", "SCAN")
        hierarchy_version = self.analysis(hierarchy["id"])
        dimensions = hierarchy_version["analysis"]["bounds"]["dimensions"]
        require(all(abs(actual - expected) < .001 for actual, expected in
                    zip(dimensions, self.inputs["hierarchy"]["expectedDimensionsMm"])), "TRS world dimensions differ")
        require(hierarchy_version["analysis"]["source"]["texturesPreserved"], "Multi-material GLB textures lost")
        self.passed("hierarchy_trs_multiple_meshes_materials_metre_y_world_dimensions",
                    dimensionsMm=dimensions)
        if not self.report.get("negativeChecksComplete"):
            current = self.detail(main_id)["currentVersionId"]
            base = {"sourceVersionId": prepared["id"], "expectedCurrentVersionId": current,
                    "operation": "RESTORE_INPUT", "requestId": str(uuid.uuid4())}
            self.clients["viewer"].request(f"/assets/{main_id}/working-versions", "POST", base, expected=(403,))
            self.clients["reviewer"].request(f"/assets/{main_id}/working-versions", "POST", base, expected=(403,))
            self.clients["editor"].request(f"/assets/{main_id}/working-versions", "POST",
                                           base | {"sourceVersionId": hierarchy_version["id"]}, expected=(404,))
            self.clients["editor"].request(f"/assets/{main_id}/working-versions", "POST",
                                           base | {"expectedCurrentVersionId": initial["id"]}, expected=(409,))
            original = self.report["actions"]["prepare"]
            repeated = self.clients["editor"].request(f"/assets/{main_id}/working-versions", "POST",
                                                       original["body"], expected=(201,))
            require(repeated["id"] == original["response"]["id"]
                    and repeated["taskId"] == original["response"]["taskId"], "Idempotent action duplicated work")
            self.clients["editor"].request(f"/assets/{main_id}/working-versions", "POST",
                                           original["body"] | {"sourceVersionId": prepared["id"]}, expected=(409,))
            self.report["negativeChecksComplete"] = True
            self.passed("viewer_reviewer_denied_cross_asset_404_stale_cas_409_idempotency")
        first = self.repair("first_hole", main_id, prepared)
        require(first["quality"]["after"]["boundaryEdgeCount"] > 0, "First repair filled all holes")
        if "continue" not in self.report["actions"]:
            self.filters(main_id, hierarchy["id"], "review")
        self.passed("first_real_ai_plan_and_single_boundary_repair", candidateVersionId=first["id"])
        continued = self.derive("continue", main_id, first["id"], "CONTINUE_REPAIR")
        require(len(continued["analysis"]["boundaryLoops"]) == 1, "Continued input must contain one hole")
        second = self.repair("second_hole", main_id, continued)
        require(second["quality"]["after"]["boundaryEdgeCount"] == 0, "Second repair left an open boundary")
        self.passed("continue_qualified_candidate_second_real_ai_plan_repair", candidateVersionId=second["id"])
        restored = self.derive("restore", main_id, prepared["id"], "RESTORE_INPUT")
        require(len(restored["analysis"]["boundaryLoops"]) == 2
                and restored["analysis"]["connectedComponents"] == 1, "Restore did not derive the historical two-hole input")
        self.check_frozen()
        self.filters(main_id, hierarchy["id"], "restored")
        self.passed("restore_historical_input_as_new_working_version", versionId=restored["id"])
        smoothed = self.derive("smooth_and_target", main_id, restored["id"], "PREPROCESS", {
            "repairWinding": True, "smoothingIterations": 1, "smoothingLambda": .15, "targetFaces": 4,
        })
        preparation = smoothed["analysis"]["preprocessing"]
        require(preparation["sourceFileModified"] is False and preparation["scanAccuracyEvaluated"] is False,
                "Preprocessing falsely modified the source or claimed scan accuracy")
        require(preparation["maxRetainedVertexDisplacementMm"] > 0, "Controlled sampled depression did not move")
        simplify = next(item for item in preparation["operations"] if item["operation"] == "SIMPLIFY_MESH")
        require(simplify["targetReached"] is False and simplify["requestedTargetFaces"] == 4,
                "Impossible simplification target was falsely reported reached")
        self.passed("measured_smoothing_winding_and_honest_simplification_limit", preprocessing=preparation)
        self.check_frozen()
        require(self.report["aiRequestsIssued"] == 2, "Actual workflow did not use exactly two recorded planning requests")
        self.report["status"] = "PASS"
        self.report["finishedAt"] = now()
        self.save()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--execute", action="store_true", help="Explicitly allow isolated real API writes and two AI requests")
    parser.add_argument("--timeout", type=int, default=300)
    args = parser.parse_args()
    if not args.execute:
        parser.error("Use --execute only after the primary agent confirms API/Worker restart.")
    workflow = Workflow(args.timeout)
    try:
        workflow.run()
    except Exception as error:
        workflow.report.update(status="FAIL", finishedAt=now(),
                               error=str(error) if isinstance(error, AcceptanceError) else type(error).__name__)
        workflow.save()
        raise
    finally:
        for client in workflow.clients.values():
            try:
                client.request("/auth/logout", "POST", {}, expected=(200, 204, 401))
            except Exception:
                pass


if __name__ == "__main__":
    main()
