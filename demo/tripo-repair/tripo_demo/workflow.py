from datetime import datetime, timezone
from pathlib import Path
import hashlib
import json
import shutil
import struct
import time
import uuid

from .client import COMPLETE, SEGMENT, ApiFailure
from .config import DEMO, PROJECT, DemoError, read_json, write_json

CASES = {"lid": "01_storage_lid", "holder": "02_pen_holder", "paperweight": "03_paperweight"}


def prepare(case):
    if case == "complex-vase":
        from .procedural import prepare_vase
        folder = prepare_vase()
        public_report(folder)
        return folder
    case_id = CASES[case]
    baseline = PROJECT.parent / "experiments/repair-validation-20261202"
    manifest = read_json(baseline / "manifest.json")
    record = next(item for item in manifest["cases"] if item["id"] == case_id)
    folder = DEMO / ".run" / (case + "-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex[:6])
    folder.mkdir(parents=True)
    source = baseline / "cases" / case_id
    for name, target in (("damaged.glb", "input.glb"), ("ground_truth.glb", "ground-truth.glb"),
                         ("missing_truth.glb", "missing-truth.glb")):
        shutil.copyfile(source / name, folder / target)
    state = {"schemaVersion": 1, "synthetic": True, "case": case_id, "label": record["label"],
             "baselineAcceptance": record["acceptance"], "geometryUnits": "GLB_METRES",
             "groundTruthUploaded": False,
             "inputSha256": hashlib.sha256((folder / "input.glb").read_bytes()).hexdigest(),
             "stages": {}}
    write_json(folder / "state.private.json", state, private=True)
    public_report(folder)
    return folder


def parts_from_glb(path):
    data = path.read_bytes()
    if len(data) < 20 or data[:4] != b"glTF":
        raise DemoError("分割结果不是有效GLB")
    version, total, length, kind = struct.unpack_from("<IIII", data, 4)
    if version != 2 or total != len(data) or kind != 0x4E4F534A or length > len(data) - 20:
        raise DemoError("分割GLB头或JSON区块无效")
    document = json.loads(data[20:20 + length])
    return sorted({node["name"] for node in document.get("nodes", [])
                   if isinstance(node.get("mesh"), int) and isinstance(node.get("name"), str)
                   and node["name"].strip()})


def public_report(folder):
    state = read_json(folder / "state.private.json")
    stages = {key: {field: value for field, value in stage.items()
                    if field not in ("response", "modelUrl", "upload")}
              for key, stage in state["stages"].items()}
    report = {key: state[key] for key in ("synthetic", "case", "label", "inputSha256",
                                          "groundTruthUploaded", "baselineAcceptance")}
    report.update(stages=stages, evaluation=state.get("evaluation"),
                  construction=state.get("construction"),
                  ui=state.get("ui", {"status": "READY", "message": "请选择残缺模型上传，再点击云端修复。"}),
                  hasTruth=(folder / "ground-truth.glb").exists(),
                  note="云接口成功不等于几何修复通过；完整真值如有，仅用于本地评估。")
    write_json(folder / "report.json", report)
    return report


def save(folder, state):
    write_json(folder / "state.private.json", state, private=True)
    public_report(folder)


def start(folder, client, stage, parts=None, mode="ai_completion", retry_rejected=False,
          retry_terminal=False):
    state = read_json(folder / "state.private.json")
    prior = state["stages"].get(stage)
    attempts = []
    if prior:
        safe_rejected = retry_rejected and prior.get("status") == "REJECTED" and not prior.get("taskId")
        safe_failed = (retry_terminal and prior.get("status") == "FAILED" and prior.get("taskId")
                       and prior.get("response", {}).get("output", {}).get("task_status") == "FAILED")
        if not (safe_rejected or safe_failed):
            raise DemoError("此阶段已有提交或提交意图，禁止自动重复付费提交；请查询原任务")
        attempts = prior.get("attempts", []) + [
            {key: prior[key] for key in ("status", "submittedAt", "httpStatus", "errorCode", "error",
                                         "taskId", "requestId", "modelVersion")
             if key in prior}]
    if hashlib.sha256((folder / "input.glb").read_bytes()).hexdigest() != state["inputSha256"]:
        raise DemoError("测试输入已改变，拒绝复用已有记录")
    if stage == "segment":
        model_url = client.config.model_url
        if model_url:
            verified = folder / "url-input.glb"
            receipt = client.download(model_url, verified, input_resource=True)
            if receipt["sha256"] != state["inputSha256"]:
                raise DemoError("公网URL不是当前损坏输入，禁止把其他模型当成测试输入")
            upload = {"method": "EXACT_URL_INPUT", "inputSha256": receipt["sha256"]}
        else:
            upload = client.temporary_upload(folder / "input.glb")
            model_url = upload["modelUrl"]
        content = {"model_url": model_url}
        parameters = {"model_version": client.config.model_version}
        model = SEGMENT
    elif stage == "completion":
        segment = state["stages"].get("segment", {})
        available = segment.get("parts", [])
        if segment.get("status") != "SUCCEEDED" or not available:
            raise DemoError("需要先成功分割并读取GLB真实mesh节点名称")
        if not parts:
            if len(available) != 1:
                raise DemoError("多个部件必须显式指定--parts；不得猜测部件名称或默认全部补全")
            parts = available
        if len(parts) != len(set(parts)) or any(part not in available for part in parts):
            raise DemoError("补全部件不在GLB真实节点中，已在付费提交前拒绝")
        if mode not in ("ai_completion", "quick_cap"):
            raise DemoError("不支持的补全模式")
        content = {"original_model_task_id": segment["taskId"]}
        # Completion has its own version contract. The official example omits it.
        # Never copy segmentation's v2 version into MeshCompletion.
        parameters = {"part_names": parts, "completion_mode": mode}
        if client.config.completion_model_version:
            parameters["model_version"] = client.config.completion_model_version
        upload = None
        model = COMPLETE
    else:
        raise DemoError("不支持的阶段")
    state["stages"][stage] = {"status": "SUBMITTING", "submittedAt": datetime.now(timezone.utc).isoformat(),
                              "model": model, "parts": parts, "mode": mode if stage == "completion" else None,
                              "attempts": attempts,
                              "modelVersion": parameters.get("model_version", "PROVIDER_DEFAULT")}
    save(folder, state)
    try:
        response = client.submit(model, content, parameters=parameters,
                                 resolve_oss=stage == "segment" and model_url.startswith("oss://"))
        output = response.get("output", {})
        task_id = output.get("task_id")
        if not task_id:
            raise DemoError("服务未返回任务ID，禁止自动重发")
        state["stages"][stage].update(status=output.get("task_status", "PENDING"),
                                      taskId=task_id, requestId=response.get("request_id"),
                                      response=response, upload=upload)
    except Exception as error:
        # A timeout can mean the provider accepted the request. Do not retry POST.
        rejected = isinstance(error, ApiFailure) and error.status in (400, 401, 403, 404, 422, 429)
        state["stages"][stage].update(status="REJECTED" if rejected else "SUBMISSION_UNCONFIRMED",
                                      error=client.config.safe_message(error))
        if isinstance(error, ApiFailure):
            state["stages"][stage].update(httpStatus=error.status, errorCode=error.code)
        save(folder, state)
        raise
    save(folder, state)
    return {key: value for key, value in state["stages"][stage].items() if key not in ("response", "upload")}


def wait(folder, client, stage, timeout=900, interval=20):
    state = read_json(folder / "state.private.json")
    entry = state["stages"].get(stage, {})
    if not entry.get("taskId"):
        raise DemoError("无可查询的任务ID；不能把未知提交当成未提交后重发")
    destination = folder / ("segmented.glb" if stage == "segment" else "completed.glb")
    deadline = time.monotonic() + timeout
    previous = None
    if entry.get("submittedAt"):
        elapsed = (datetime.now(timezone.utc) - datetime.fromisoformat(entry["submittedAt"])).total_seconds()
        if elapsed < 10:
            time.sleep(10 - elapsed)
    while True:
        response = client.task(entry["taskId"])
        output = response.get("output", {})
        status = output.get("task_status", "UNKNOWN")
        entry.update(status=status, response=response)
        save(folder, state)
        if status != previous:
            print(json.dumps({"stage": stage, "taskStatus": status}, ensure_ascii=False), flush=True)
            previous = status
        if status == "SUCCEEDED":
            results = output.get("results", [])
            result = results[0] if results else {}
            model_url = result.get("seg_model_url" if stage == "segment" else "model_url") or result.get("model_url")
            if not model_url:
                raise DemoError("成功响应缺少模型产物URL")
            if not destination.exists():
                entry["artifact"] = client.download(model_url, destination)
            if stage == "segment":
                entry["parts"] = parts_from_glb(destination)
                if not entry["parts"]:
                    save(folder, state)
                    raise DemoError("分割结果无具名mesh节点，禁止猜测付费补全部件")
            save(folder, state)
            return public_report(folder)
        if status in ("FAILED", "CANCELED", "UNKNOWN"):
            entry["errorCode"] = output.get("code")
            entry["error"] = client.config.safe_message(output.get("message", status))
            save(folder, state)
            raise DemoError(f"{stage}任务未成功：{entry['errorCode']} / {entry['error']}")
        if time.monotonic() >= deadline:
            raise DemoError("轮询等待超时；已保存原任务ID，可以继续wait，不能重新submit")
        time.sleep(interval)
