"""Run the exact damaged input through existing local business APIs, once.

No reference geometry, direct SQL, worker bypass, automatic adoption or archive.
Existing private environment and Session implementation are reused.
"""
import argparse
import hashlib
import sys
import time
from pathlib import Path

from .config import DEMO, PROJECT, DemoError, read_json, write_json

sys.path.insert(0, str(PROJECT / "scripts"))
from acceptance import Session  # noqa: E402
from dev import environment  # noqa: E402


def run(folder, timeout, boundary=None, paired=False):
    folder = folder.resolve()
    if not folder.is_relative_to((DEMO / ".run").resolve()):
        raise DemoError("只允许独立Demo实验目录")
    source = folder / "input.glb"
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    cloud_state = read_json(folder / "state.private.json")
    if digest != cloud_state["inputSha256"]:
        raise DemoError("损坏输入已改变")
    state_path = folder / "local-project-state.private.json"
    state = read_json(state_path) if state_path.exists() else {
        "source": "REAL_LOCAL_PROJECT_HTTP_WORKFLOW", "inputSha256": digest,
        "groundTruthSentToPlannerOrWorker": False, "runId": folder.name,
        "adopted": False, "archived": False, "chainTransactions": False,
    }
    if state["inputSha256"] != digest:
        raise DemoError("本地对比输入不一致")
    if state.get("error"):
        state.setdefault("attemptErrors", []).append(state.pop("error"))
    state["status"] = "RUNNING"

    def save():
        write_json(state_path, state, private=True)
        write_json(folder / "local-project-report.json", state)

    def wait(read, complete, label):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            value = read()
            if complete(value):
                return value
            if value.get("status") in ("FAILED", "CANCELLED"):
                raise DemoError(label + "未成功：" + str(value.get("errorCode", "UNKNOWN")))
            time.sleep(2)
        raise DemoError(label + "等待超时；已有ID保留，禁止重发未知模型请求")

    env = environment()
    client = Session(env.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1")
    client.login(env["APP_ADMIN_USERNAME"], env["APP_ADMIN_PASSWORD"])
    try:
        state["services"] = client.request("/system/status")
        save()
        if not state.get("projectId"):
            name = "修复效果对比 · 扭转花瓶 · " + folder.name
            projects = [item for item in client.request("/projects") if item["name"] == name]
            project = projects[0] if projects else client.request("/projects", "POST", {
                "name": name, "description": "同一合成残缺输入，本地正式项目与Tripo对比；不采用、不归档、不上链。",
            }, expected=(200, 201))
            state["projectId"] = project["id"]
            save()
        if not state.get("sharedWith"):
            client.request(f"/projects/{state['projectId']}/members/model_operator", "PUT",
                           {"role": "EDITOR"}, expected=(200, 201, 204))
            state["sharedWith"] = ["model_operator"]
            save()
        if not state.get("assetId"):
            if state.get("uploadIssued"):
                raise DemoError("上次上传结果未确认；先核对项目资产，不能重复创建")
            state["uploadIssued"] = True
            save()
            asset = client.request("/assets", "POST", multipart=({
                "projectId": state["projectId"], "name": "扭转花瓶 · 同源残缺输入",
                "units": "m", "upAxis": "Y", "sourceType": "LOCAL_IMPORT",
            }, source), expected=(200, 201, 202))
            state["assetId"] = asset["id"]
            save()
        asset_id = state["assetId"]
        asset = wait(lambda: client.request("/assets/" + asset_id),
                     lambda value: any(v["id"] == value["currentVersionId"] and v.get("analysis")
                                       for v in value["versions"]), "实际模型分析")
        version = next(v for v in asset["versions"] if v["id"] == asset["currentVersionId"])
        state["inputVersionId"] = version["id"]
        analysis = version["analysis"]
        if analysis["source"]["sha256"] != digest:
            raise DemoError("本地项目的实际输入摘要不一致")
        state["analysis"] = analysis
        state["assetFiles"] = version["files"]
        state["analysisTaskIds"] = [task["id"] for task in asset.get("tasks", [])
                                    if task["taskType"] == "ANALYZE_MODEL"]
        save()
        print({"assetId": asset_id, "boundaryLoops": len(analysis["boundaryLoops"]),
               "supported": analysis.get("supportedStrategies"),
               "conditional": analysis.get("conditionalStrategies")}, flush=True)
        loops = analysis["boundaryLoops"]
        if paired and (len(loops) != 2 or any(not loop.get("methodEligibility", {})
                .get("radial_shell_patch_v1", {}).get("eligible") for loop in loops)):
            raise DemoError("成对环向方法尚未通过当前版本的实算分析")
        if boundary and boundary not in {loop["id"] for loop in loops}:
            raise DemoError("请求边界不是当前模型的实算边界")
        if boundary and state.get("selectedBoundary") != boundary:
            if state.get("repairTaskId") or state.get("approvalIssued"):
                raise DemoError("已有执行记录，不能更改本次比较目标")
            if state.get("plan"):
                state.setdefault("planHistory", []).append(state["plan"])
            for field in ("planId", "plan", "planningIssued", "contextSaved"):
                state.pop(field, None)
            state["selectedBoundary"] = boundary
            save()
        if not state.get("contextSaved"):
            path = f"/assets/{asset_id}/versions/{version['id']}/context"
            context = client.request(path)
            client.request(path, "PUT", {
                "revision": context["revision"],
                "selections": [{"boundaryLoopId": loop["id"], "role": "REPAIR",
                                "name": "待检查的侧壁缺损边界 " + loop["id"],
                                "note": "已知合成残缺花瓶的侧壁缺损；保留顶部功能瓶口与内部空腔。"}
                               for loop in loops if not boundary or loop["id"] == boundary],
                "protectionNote": "全部已观测几何和尺寸保持；不读取或上传完整真值，不做真值配准。",
            })
            state["contextSaved"] = True
            save()
        goal = (f"[local-tripo-compare:{folder.name}] 对这一份扭转多瓣空心花瓶的实测侧壁缺损提出修复方案。"
                "保持全部已观测几何、原始尺寸、顶部功能瓶口与内部空腔。"
                "仅依据实际边界methodEligibility和允许的方法，不把扭转多瓣曲面视为圆柱或平面。"
                "没有人工确认的镜像平面；不得使用完整模型或隐藏真值。"
                "如现有算法不满足，返回manual_review并说明具体残差、拒绝原因和能力缺口，不强行生成补片。")
        if boundary:
            goal += f"本轮唯一指定目标为{boundary}，其余实测边界暂不处理；不要把多目标歧义作为拒绝理由。"
        if paired:
            goal += ("本轮人员明确要求同时修复B001/B002成对的内外侧壁缺损，二者均已保存为REPAIR。"
                     "根据当前实测radial_shell_patch_v1的适用性、遮挡验证和间距提出方案；"
                     "不要仍将方法集视为只有平面/圆柱/镜像。不可并入任何其他开口。")
        if not state.get("planId") and state.get("planningIssued"):
            plans = client.request("/assets/" + asset_id).get("plans", [])
            matches = [plan for plan in plans if plan.get("goal") == goal]
            if len(matches) != 1:
                raise DemoError("规划提交结果未确认；保留现场，不重复模型请求")
            state["planId"] = matches[0]["id"]
            save()
        if not state.get("planId"):
            state["planningIssued"] = True
            save()
            plan = client.request("/assets/" + asset_id + "/plans", "POST",
                                  {"goal": goal}, expected=(200, 201, 202))
            state["planId"] = plan["id"]
            save()
        plan = wait(lambda: client.request("/plans/" + state["planId"]),
                    lambda value: bool(value.get("draft")), "真实Harness规划")
        state["plan"] = plan
        draft = plan["draft"]
        if draft["strategy"] == "manual_review":
            state.update(status="NO_EXECUTABLE_LOCAL_REPAIR", repairExecuted=False,
                         candidateProduced=False,
                         conclusion="正式项目分析和真实AI规划已执行；当前方法不适用，未强行发布候选。")
            save()
            print({"status": state["status"], "strategy": draft["strategy"]}, flush=True)
            return
        if draft["strategy"] not in ("planar_patch_v1", "cylindrical_patch_v1", "radial_shell_patch_v1"):
            raise DemoError("未提供真实对称先验，不允许为输出候选而批准镜像")
        parameters = draft.get("parameters") or {}
        target = parameters.get("boundaryLoopId")
        eligible = next((loop for loop in loops if loop["id"] == target), None)
        radial_valid = (paired and draft["strategy"] == "radial_shell_patch_v1"
                        and set(parameters.get("boundaryLoopIds", [])) == {"B001", "B002"})
        if (not radial_valid and (not eligible or not eligible.get("methodEligibility", {})
                .get(draft["strategy"], {}).get("eligible"))):
            raise DemoError("草案目标未通过实测方法适配，不强制执行")
        if not state.get("repairTaskId"):
            if state.get("approvalIssued"):
                raise DemoError("上次批准结果未确认；先核对原计划任务，不能再次执行")
            state["approvalIssued"] = True
            save()
            task = client.request("/plans/" + state["planId"] + "/approve", "POST",
                                  {"assumptionsConfirmed": True, "parameters": parameters},
                                  expected=(200, 201, 202))
            state["repairTaskId"] = task["id"]
            save()
        task = wait(lambda: client.request("/jobs/" + state["repairTaskId"]),
                    lambda value: value["status"] == "COMPLETED", "实际CPU修复")
        detail = client.request("/assets/" + asset_id)
        output_id = (task.get("result") or {}).get("outputVersionId")
        candidate = next(v for v in detail["versions"] if v["id"] == output_id)
        state.update(status="CANDIDATE_PRODUCED", repairExecuted=True, candidateProduced=True,
                     candidate=candidate)
        downloads = {}
        for file in candidate["files"]:
            data = client.request("/files/" + file["id"] + "/content", binary=True)
            if hashlib.sha256(data).hexdigest() != file["sha256"]:
                raise DemoError("正式候选下载摘要不一致")
            destination = folder / ("formal-" + file["role"] + "." + file["format"])
            destination.write_bytes(data)
            downloads[file["role"]] = {"path": destination.name, "sha256": file["sha256"],
                                       "bytes": len(data)}
        state["downloadedArtifacts"] = downloads
        save()
    except Exception as error:
        state["status"] = "ERROR"
        state["error"] = str(error)[:400]
        save()
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", type=Path, required=True)
    parser.add_argument("--timeout", type=int, default=600)
    parser.add_argument("--boundary", help="显式选择一条实际边界，保留前一次规划证据")
    parser.add_argument("--paired", action="store_true", help="实算适用时明确授权成对内外壳范围")
    args = parser.parse_args()
    run(args.run, args.timeout, args.boundary, args.paired)
