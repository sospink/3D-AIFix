#!/usr/bin/env python3
"""Populate an empty RE:FORM workspace through its real, role-separated HTTP flow.

Calls the configured planner and CPU Worker. Never provides complete reference
geometry to either service, and never writes business records directly to MySQL.
Progress is persisted so a failed/unknown model call is inspected before retrying.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
from pathlib import Path
import struct
import sys
import time
from urllib.parse import urlencode
import uuid
import zipfile

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from acceptance import AcceptanceError, Session, require, wait_for  # noqa: E402
from dev import environment  # noqa: E402

OUTPUT = ROOT / ".run/presentation-workflow"
ACCOUNTS = (
    ("project_manager", "林知远 · 项目负责人", "OWNER"),
    ("model_operator", "陈予安 · 三维操作员", "EDITOR"),
    ("quality_reviewer", "周书宁 · 质量评审员", "REVIEWER"),
    ("asset_viewer", "许清和 · 资产访客", "VIEWER"),
)


def glb_texture(data):
    require(data[:4] == b"glTF", "Expected actual GLB model")
    length = struct.unpack_from("<I", data, 12)[0]
    document = json.loads(data[20:20 + length])
    images = document.get("images", [])
    require(len(images) == 1 and "bufferView" in images[0], "Embedded texture missing")
    binary_start = 20 + length + 8
    view = document["bufferViews"][images[0]["bufferView"]]
    start = binary_start + view.get("byteOffset", 0)
    image = data[start:start + view["byteLength"]]
    return hashlib.sha256(image).hexdigest()


def save(report):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))


def upload_model(operator, project_id, case):
    file = ROOT / case["damagedInput"]
    data = file.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    require(digest == case["inputSha256"], "Input changed after design validation")
    session = operator.request("/upload-sessions", "POST", {
        "projectId": project_id, "name": case["name"], "filename": case["id"] + "-damaged.glb",
        "sizeBytes": len(data), "sha256": digest, "units": "m", "upAxis": "Y",
        "idempotencyKey": uuid.uuid5(uuid.NAMESPACE_URL, project_id + digest).hex,
    }, expected=(200, 201))
    for index in range(session["chunkCount"]):
        chunk = data[index * session["chunkSizeBytes"]:(index + 1) * session["chunkSizeBytes"]]
        temporary = OUTPUT / "upload-chunk.bin"
        temporary.write_bytes(chunk)
        try:
            operator.request(f"/upload-sessions/{session['id']}/chunks/{index}", "PUT",
                             multipart=({"sha256": hashlib.sha256(chunk).hexdigest()}, temporary))
        finally:
            temporary.unlink(missing_ok=True)
    return operator.request(f"/upload-sessions/{session['id']}/complete", "POST", {},
                            expected=(200, 201, 202))


def prepare(admin, base, password, report, collection):
    existing = admin.request("/users?" + urlencode({"page": 1, "size": 100}))["items"]
    names = {item["username"] for item in existing}
    allowed = {name for name, _, _ in ACCOUNTS} | {report["adminUsername"]}
    require(names <= allowed, "Workspace contains unrelated users; reset must be explicit")
    admin.request("/users/" + report["adminUsername"], "PATCH",
                  {"displayName": "RE:FORM · 平台管理员"}, expected=(200, 204))
    clients = {}
    for name, display_name, _ in ACCOUNTS:
        if name not in names:
            admin.request("/users", "POST", {"username": name, "displayName": display_name,
                                           "password": password, "role": "MEMBER"},
                          expected=(200, 201))
        client = Session(base)
        require(client.login(name, password)["authenticated"], "Role account login failed")
        clients[name] = client
    owner = clients["project_manager"]
    if not report.get("projectId"):
        projects = owner.request("/projects")
        require(not projects, "Expected a clean project workspace")
        project = owner.request("/projects", "POST", {
            "name": collection["name"],
            "description": "日用品数字修复与材质展示：托盘、笔筒、镇纸。样件为原创设计生成，"
                           "通过实际上传、AI方案规划、人工确认、几何修复、评审与归档形成完整记录；"
                           "不作为扫描仪精度或真实原貌恢复结论。",
        }, expected=(200, 201))
        report["projectId"] = project["id"]
        save(report)
    project_id = report["projectId"]
    for name, _, role in ACCOUNTS:
        if role != "OWNER":
            owner.request(f"/projects/{project_id}/members/{name}", "PUT", {"role": role},
                          expected=(200, 201, 204))
    clients["asset_viewer"].request("/users", expected=(403,))
    report["accounts"] = [{"username": report["adminUsername"], "role": "ADMIN"}] + [
        {"username": name, "displayName": label, "role": role} for name, label, role in ACCOUNTS]
    save(report)
    return clients


def process_case(clients, report, case, timeout):
    state = report["cases"].setdefault(case["id"], {"name": case["name"], "status": "RUNNING"})
    operator, reviewer = clients["model_operator"], clients["quality_reviewer"]
    viewer = clients["asset_viewer"]
    project_id = report["projectId"]
    if not state.get("assetId"):
        uploaded = upload_model(operator, project_id, case)
        state["assetId"] = uploaded["id"]
        save(report)
    asset_id = state["assetId"]
    detail = wait_for(lambda: operator.request("/assets/" + asset_id),
                      lambda value: any(version.get("analysis") for version in value["versions"]),
                      lambda value: value["status"] == "FAILED", timeout, case["id"] + " analysis")
    working = next(version for version in detail["versions"] if version.get("analysis"))
    analysis = working["analysis"]
    require(analysis["source"]["texturesPreserved"], "Working texture was discarded")
    require(len(analysis["boundaryLoops"]) == 1, "Expected one explicit damage boundary")
    canonical = next(file for file in working["files"] if file["role"].lower() == "canonical")
    require(canonical["format"] == "glb", "Working input must preserve GLB texture")
    prefix = f"/assets/{asset_id}/versions/{working['id']}"
    state["workingVersionId"] = working["id"]
    if not state.get("planId"):
        context = operator.request(prefix + "/context")
        if context["revision"] == 0:
            context = operator.request(prefix + "/context", "PUT", {
                "revision": context["revision"],
                "selections": [{"boundaryLoopId": analysis["boundaryLoops"][0]["id"],
                                "role": "REPAIR", "name": "局部缺损修复区域",
                                "note": case["description"]}],
                "protectionNote": "保留所有观测顶点、有向面、原始UV与材质；"
                                  "不自动封闭功能开口，补片纹理仅作推断。",
            })
            context = operator.request(prefix + "/references", "POST", {
                "revision": context["revision"], "kind": "NOTE", "title": "设计与修复要求",
                "description": case["goal"],
            })
            context = operator.request(prefix + "/references", "POST", {
                "revision": context["revision"], "kind": "DIMENSION", "title": "设计尺寸",
                "description": "自主设计的标称外形尺寸，仅作人工参考；实际分析以网格为准。",
                "dimensions": [{"label": axis, "value": size, "unit": "mm"} for axis, size in
                               zip(("宽度", "高度", "深度"), case["dimensionsMm"])],
            })
            operator.request(prefix + "/references", "POST", multipart=({
                "revision": context["revision"], "title": "原始材质纹理",
                "description": "模型内嵌颜色贴图的设计样本，不是真实拍摄照片。",
            }, ROOT / case["texture"]))
        templates = operator.request(f"/projects/{project_id}/repair-templates?" + urlencode({
            "q": case["name"], "page": 1, "size": 10}))
        template = next((item for item in templates["items"] if item["name"] == case["name"]), None)
        if template is None:
            template = operator.request(f"/projects/{project_id}/repair-templates", "POST", {
                "name": case["name"], "description": case["description"],
                "goal": case["goal"], "constraints": "仅适用于该样件且须重新核对边界与材质。",
                "enabled": True,
            }, expected=(200, 201))
        viewer.request(f"/assets/{asset_id}/plans", "POST", {"goal": case["goal"]}, expected=(403,))
        plan = operator.request(f"/assets/{asset_id}/plans", "POST", {
            "goal": case["goal"], "templateId": template["id"],
            "templateRevision": template["revision"],
        }, expected=(200, 201, 202))
        state["planId"] = plan["id"]
        save(report)
    plan = wait_for(lambda: operator.request("/plans/" + state["planId"]),
                    lambda value: bool(value.get("draft")),
                    lambda value: value["status"] == "FAILED", timeout, case["id"] + " AI planning")
    require(plan["draft"]["strategy"] == case["strategy"], "Planner selected an unsupported method")
    require(plan["draft"]["requiresHumanConfirmation"], "Confirmation requirement missing")
    if not state.get("taskId"):
        task = operator.request("/plans/" + state["planId"] + "/approve", "POST", {
            "assumptionsConfirmed": True, "parameters": case["parameters"],
        }, expected=(200, 201, 202))
        state["taskId"] = task["id"]
        save(report)
    task = wait_for(lambda: operator.request("/jobs/" + state["taskId"]),
                    lambda value: value["status"] == "COMPLETED",
                    lambda value: value["status"] in ("FAILED", "CANCELLED"),
                    timeout, case["id"] + " repair")
    detail = operator.request("/assets/" + asset_id)
    candidate = next(version for version in detail["versions"] if version["kind"] == "CANDIDATE")
    quality = candidate["quality"]
    require(quality["checksPassed"] and quality["observedVerticesMaxDeltaMm"] == 0,
            "Geometry preservation checks failed")
    require(quality["appearance"]["texturesPreserved"], "Candidate texture missing")
    preview = next(file for file in candidate["files"] if file["role"].lower() == "preview")
    output = operator.request("/files/" + preview["id"] + "/content", binary=True)
    require(hashlib.sha256(output).hexdigest() == preview["sha256"], "Candidate bytes mismatch")
    source_texture = glb_texture((ROOT / case["damagedInput"]).read_bytes())
    require(glb_texture(output) == source_texture, "Observed texture bytes changed")
    (OUTPUT / (case["id"] + "-candidate.glb")).write_bytes(output)
    state.update(candidateVersionId=candidate["id"], strategy=case["strategy"],
                 observedVerticesMaxDeltaMm=quality["observedVerticesMaxDeltaMm"],
                 patchFaceCount=quality["patchFaceCount"], textureSha256=source_texture)
    save(report)
    if not state.get("archiveId"):
        reviewer.request(f"/assets/{asset_id}/decisions", "POST", {
            "candidateVersionId": candidate["id"], "decision": "ADOPT",
            "note": "已核对缺损边界、观测几何保留、贴图连续性与质量报告。"
                    "采用为设计样件修复成果；补片外观为推断，不作为实物原貌或制造精度保证。",
        }, expected=(200, 201))
        archives = reviewer.request("/archives?" + urlencode({"projectId": project_id, "page": 1, "size": 20}))
        state["archiveId"] = next(item["id"] for item in archives["items"] if item["assetId"] == asset_id)
        save(report)
    manifest = viewer.request("/archives/" + state["archiveId"] + "/manifest", binary=True)
    require(json.loads(manifest)["candidate"]["quality"]["appearance"]["texturesPreserved"],
            "Frozen archive lost appearance evidence")
    bundle = viewer.request("/archives/" + state["archiveId"] + "/export", binary=True)
    with zipfile.ZipFile(io.BytesIO(bundle)) as archive:
        require(json.loads(archive.read("manifest.json")) == json.loads(manifest), "Manifest drift")
        index = json.loads(archive.read("bundle-index.json"))
        for item in index["files"]:
            content = archive.read(item["path"])
            require(len(content) == item["byteSize"] and
                    hashlib.sha256(content).hexdigest() == item["sha256"], "Archive file checksum mismatch")
    (OUTPUT / (case["id"] + "-delivery.zip")).write_bytes(bundle)
    state.update(status="PASS", taskStatus=task["status"], zipFileCount=len(index["files"]))
    save(report)
    print("PASS " + case["name"] + " → 分块上传 / 分析 / AI方案 / 修复 / 评审 / 贴图归档", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--timeout", type=int, default=360)
    arguments = parser.parse_args()
    env = environment()
    base = env.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    collection = json.loads((ROOT / "backend/tests/fixtures/presentation/collection.json").read_text())
    path = OUTPUT / "report.json"
    report = json.loads(path.read_text()) if path.exists() else {
        "status": "RUNNING", "adminUsername": env["APP_ADMIN_USERNAME"], "cases": {},
        "inputProvenance": "PROCEDURAL_DESIGN_NOT_PHYSICAL_SCAN",
        "startedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    }
    admin = Session(base)
    admin.login(env["APP_ADMIN_USERNAME"], env["APP_ADMIN_PASSWORD"])
    try:
        clients = prepare(admin, base, env["APP_ADMIN_PASSWORD"], report, collection)
        for case in collection["models"]:
            process_case(clients, report, case, arguments.timeout)
        report["system"] = admin.request("/system/status")
        report["status"] = "PASS"
        report.pop("error", None)
    except Exception as error:
        report["status"] = "FAIL"
        report["error"] = str(error) if isinstance(error, AcceptanceError) else type(error).__name__
        raise
    finally:
        report["updatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        save(report)
    print("Presentation workflow: " + str(path), flush=True)


if __name__ == "__main__":
    main()
