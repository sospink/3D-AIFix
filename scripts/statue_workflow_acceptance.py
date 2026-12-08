"""User-authorized formal research workflow, using only real application APIs.

The existing damaged asset is re-analysed, planned by Harness, repaired by Worker,
reviewed for research use and archived. No external candidate is injected.
"""
import hashlib
import io
import json
import time
import zipfile
import uuid

from acceptance import Session
from dev import ROOT, environment


def run(recover_export=False):
    folder = ROOT/".run/statue-complex-20261207"
    imported = json.loads((folder/"system-import.json").read_text())
    path = folder/"formal-workflow.json"
    state = json.loads(path.read_text()) if path.exists() else {
        "projectId": imported["projectId"], "assetId": imported["assets"]["input"]["id"],
        "purpose": "USER_AUTHORIZED_INTERNAL_RESEARCH_HYPOTHESIS_ARCHIVE",
        "externalCandidateInjected": False, "groundTruthUsedByRepair": False,
    }
    def save():
        path.write_text(json.dumps(state, ensure_ascii=False, indent=2))
    def once(key, action):
        if state.get(key):
            return state[key]
        if state.get(key+"Issued"):
            raise RuntimeError(key+" outcome unknown: inspect saved task/asset before resubmission")
        state[key+"Issued"] = True
        save()
        state[key] = action()
        save()
        return state[key]
    def wait(read, done, timeout=300):
        deadline = time.monotonic()+timeout
        while time.monotonic() < deadline:
            result = read()
            if done(result):
                return result
            if result.get("status") in ("FAILED", "CANCELLED", "STALE"):
                raise RuntimeError("Terminal workflow result: "+str(result.get("errorCode", result["status"])))
            time.sleep(2)
        raise TimeoutError("Workflow task IDs retained; no automatic resubmission")
    env = environment()
    client = Session("http://127.0.0.1:8080/api/v1")
    client.login(env["APP_ADMIN_USERNAME"], env["APP_ADMIN_PASSWORD"])
    asset_id = state["assetId"]
    def detail():
        return client.request("/assets/"+asset_id)
    try:
        analysis_job = once("analysisJob", lambda: client.request(f"/assets/{asset_id}/analyze", "POST", {}, expected=(201, 200)))
        wait(lambda: client.request("/jobs/"+analysis_job["id"]), lambda value: value["status"] == "COMPLETED")
        asset = detail()
        version = next(v for v in asset["versions"] if v["id"] == asset["currentVersionId"])
        analysis = version["analysis"]
        assert "local_symmetry_patch_v1" in analysis["conditionalStrategies"]
        assert analysis["algorithmVersion"] in {"reform-cpu-geometry-1.6", "reform-cpu-geometry-1.6.1"}
        assert len(analysis["boundaryLoops"]) == 1
        boundary = analysis["boundaryLoops"][0]["id"]
        state["inputVersionId"] = version["id"]
        context_path = f"/assets/{asset_id}/versions/{version['id']}/context"
        if not state.get("contextSaved"):
            context = client.request(context_path)
            client.request(context_path, "PUT", {
                "revision": context["revision"],
                "selections": [{"boundaryLoopId": boundary, "role": "REPAIR", "name": "研究用途局部上肢补建", "note": "仅采用既有对应部件先验"}],
                "protectionNote": "保留全部观测顶点和面；平面法向X+，offsetMm=0，仅局部对应部件，不声明全局对称或精细原貌。",
            })
            state["contextSaved"] = True
            save()
        if not state.get("referenceSaved"):
            context = client.request(context_path)
            if not any(r["title"] == "本次研究修复与归档依据" for r in context["references"]):
                client.request(context_path.removesuffix("/context")+"/references", "POST", {
                    "revision": context["revision"], "kind": "NOTE", "title": "本次研究修复与归档依据",
                    "description": "按用户本轮指示，实际执行当前已登记的local_symmetry_patch_v1研究补建并归档。确认局部对应平面normal=[1,0,0]、offsetMm=0、source=user_confirmed，缺失方向X+。reconstructionMode=RESEARCH_HYPOTHESIS；seamGapMm=0.5、transitionMm=6、collarTension=1。只用残缺模型中的对侧完好部件，保护原观测。旧独立实验的形状误差P95约8.7mm，仅作既有研究证据，不是本次精度认证。Stanford Armadillo公开扫描重建数据仅限内部研究，商业产品另需许可。两轮旧生成程序的拒绝是历史实验结果，不是本次受控内核的执行结果。",
                    "dimensions": [],
                }, expected=(200, 201))
            state["referenceSaved"] = True
            save()
        goal = (f"用户确认按内部研究用途补建{boundary}并完成评审归档。选择已登记的local_symmetry_patch_v1，"
                "利用残缺输入中的对侧完整上肢，仅局部对应，禁止用平面封口代替三维部件。"
                "确认symmetryPlane={normal:[1,0,0],offsetMm:0,source:user_confirmed}，法向X+指向缺失侧。"
                "reconstructionMode=RESEARCH_HYPOTHESIS，localSymmetry={seamGapMm:0.5,transitionMm:6,collarTension:1}。"
                "保留全部原观测顶点和面；该研究假设不保证整体对称或精细原貌，执行检查失败必须拒绝，不回填外部产物。")
        if recover_export and not state.get("exportRecoveryApplied"):
            failed = client.request("/jobs/"+state["repairJob"]["id"])
            if failed["status"] != "FAILED" or failed.get("errorCode") != "MODEL_COMPLEXITY_LIMIT":
                raise RuntimeError("Export recovery is allowed only for the recorded known terminal failure")
            revised_goal = goal+" 前次失败已定位为无索引材质导出顶点重复展开；当前1.6.1改为共享顶点索引导出，保持原规模限制，原失败记录保留。本次仍需执行并通过全部检查。"
            followup = once("exportRecoveryPlan", lambda: client.request(f"/assets/{asset_id}/repair-feedback", "POST", {
                "requestId": str(uuid.uuid4()), "parentTaskId": failed["id"], "goal": revised_goal,
            }, expected=(201,)))
            state.setdefault("attemptHistory", []).append({
                "plan": state["plan"], "repairJob": state["repairJob"],
                "planResult": state.get("planResult"), "error": state.get("error"),
            })
            state["plan"] = followup
            state.pop("repairJob", None)
            state.pop("repairJobIssued", None)
            state.pop("planResult", None)
            state["exportRecoveryApplied"] = True
            save()
        plan = once("plan", lambda: client.request(f"/assets/{asset_id}/plans", "POST", {"goal": goal}, expected=(201,)))
        planned = wait(lambda: client.request("/plans/"+plan["id"]), lambda value: value["status"] in ("DRAFT", "APPROVED"))
        state["planResult"] = planned
        save()
        draft = planned["draft"]
        if draft["strategy"] != "local_symmetry_patch_v1":
            raise RuntimeError("Planner requested manual/other strategy; retain original evidence")
        params = draft["parameters"]
        assert params["reconstructionMode"] == "RESEARCH_HYPOTHESIS"
        assert params["boundaryLoopId"] == boundary
        assert params["symmetryPlane"] == {"normal": [1, 0, 0], "offsetMm": 0, "source": "user_confirmed"}
        expected = {"seamGapMm": .5, "transitionMm": 6, "collarTension": 1}
        assert (expected | params.get("localSymmetry", {})) == expected
        job = once("repairJob", lambda: client.request("/plans/"+plan["id"]+"/approve", "POST", {
            "assumptionsConfirmed": True, "parameters": params,
        }))
        completed = wait(lambda: client.request("/jobs/"+job["id"]), lambda value: value["status"] == "COMPLETED")
        state["repairTask"] = completed
        candidate = next(v for v in detail()["versions"] if v.get("taskId") == job["id"] and v["kind"] == "CANDIDATE")
        q = candidate["quality"]
        assert q["checksPassed"] and q["reconstructionMode"] == "RESEARCH_HYPOTHESIS"
        assert q["observedVerticesMaxDeltaMm"] == 0 and q["observedFacesPreserved"]
        assert q["exportRoundtrip"]["checksPassed"]
        assert q["localPatchQuality"]["localIntersection"]["status"] == "PASS"
        assert q["exportRoundtrip"]["localPatchQuality"]["localIntersection"]["status"] == "PASS"
        state["candidate"] = candidate
        save()
        for file in candidate["files"]:
            content = client.request(file["contentUrl"].removeprefix("/api/v1"), binary=True)
            assert hashlib.sha256(content).hexdigest() == file["sha256"]
            (folder/f"formal-{file['role']}.{file['format']}").write_bytes(content)
        decision = once("decision", lambda: client.request(f"/assets/{asset_id}/decisions", "POST", {
            "candidateVersionId": candidate["id"], "decision": "ADOPT",
            "note": "依据用户本轮明确要求完成内部研究流程，采用为研究用途推测补建资产并归档。当前正式任务的原几何保留、局部交叉及导出检查通过；不视为精细原貌还原验收。先前独立实验形状误差P95约8.7mm仅供研究参考，不代表本次精度认证。公开扫描数据仅供内部研究，商业产品另需许可。",
        }, expected=(201, 200)))
        archive_id = decision["archiveId"]
        state["archiveId"] = archive_id
        save()
        manifest_bytes = client.request(f"/archives/{archive_id}/manifest", binary=True)
        manifest = json.loads(manifest_bytes)
        assert manifest["execution"]["id"] == job["id"]
        assert manifest["plan"]["id"] == plan["id"]
        assert manifest["candidate"]["quality"]["reconstructionMode"] == "RESEARCH_HYPOTHESIS"
        (folder/"formal-manifest.json").write_bytes(manifest_bytes)
        evidence = wait(lambda: client.request(f"/archives/{archive_id}/evidence"),
                        lambda value: not value.get("enabled") or value["status"] == "CONFIRMED", timeout=240)
        state["evidence"] = evidence
        save()
        if evidence["status"] == "CONFIRMED":
            verification = client.request(f"/archives/{archive_id}/evidence/verify", "POST", {})
            assert verification["chainStatus"] == "MATCH" and verification["filesStatus"] == "MATCH"
            state["evidenceVerification"] = verification
            save()
        bundle = client.request(f"/archives/{archive_id}/export", binary=True)
        with zipfile.ZipFile(io.BytesIO(bundle)) as delivery:
            assert json.loads(delivery.read("manifest.json")) == manifest
            index = json.loads(delivery.read("bundle-index.json"))
            for item in index["files"]:
                data = delivery.read(item["path"])
                assert len(data) == item["byteSize"] and hashlib.sha256(data).hexdigest() == item["sha256"]
        (folder/"formal-delivery.zip").write_bytes(bundle)
        state.update(status="PASS", archiveZipHashVerified=True, archiveFileCount=len(index["files"]),
                     archiveUrl=f"http://localhost:3000/?page=archives&project={state['projectId']}&archive={archive_id}",
                     studioUrl=f"http://localhost:3000/?page=studio&project={state['projectId']}&asset={asset_id}")
        state.pop("error", None)
        save()
        print(json.dumps({k: state[k] for k in ("status", "assetId", "archiveId", "archiveUrl", "archiveFileCount")}, ensure_ascii=False))
    except Exception as error:
        state.update(status="FAILED_OR_PENDING", error=str(error))
        save()
        raise


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--resume-after-export-fix", action="store_true")
    args = parser.parse_args()
    run(args.resume_after_export_fix)
