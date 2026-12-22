#!/usr/bin/env python3
"""Real local acceptance: users/RBAC -> upload -> Harness -> repair -> review/archive.

Invokes the configured model and creates explicitly named acceptance data. No mocks,
historical repaired files or credentials are written to the report.
"""
import argparse
import hashlib
import http.cookiejar
import io
import json
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile
from dev import ROOT, environment


class AcceptanceError(RuntimeError):
    pass


class Session:
    def __init__(self, base):
        self.base = base.rstrip("/")
        self.cookies = http.cookiejar.CookieJar()
        self.http = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.cookies), urllib.request.ProxyHandler({}))

    def request(self, path, method="GET", body=None, *, expected=(200,), binary=False,
                multipart=None, form=False):
        headers = {}
        if method not in ("GET", "HEAD"):
            token = self.request("/auth/csrf")
            headers[token["headerName"]] = token["token"]
        data = None
        if multipart:
            fields, file_path = multipart
            boundary = "Aifix" + uuid.uuid4().hex
            blocks = []
            for key, value in fields.items():
                blocks.append((f"--{boundary}\r\nContent-Disposition: form-data; "
                               f'name="{key}"\r\n\r\n{value}\r\n').encode())
            blocks.append((f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; "
                           f'filename="{file_path.name}"\r\n'
                           "Content-Type: application/octet-stream\r\n\r\n").encode())
            blocks += [file_path.read_bytes(), f"\r\n--{boundary}--\r\n".encode()]
            data = b"".join(blocks)
            headers["Content-Type"] = "multipart/form-data; boundary=" + boundary
        elif body is not None:
            data = (urllib.parse.urlencode(body).encode() if form else
                    json.dumps(body, ensure_ascii=False).encode())
            headers["Content-Type"] = ("application/x-www-form-urlencoded" if form else
                                       "application/json")
        request = urllib.request.Request(self.base + path, data=data, headers=headers,
                                         method=method)
        try:
            with self.http.open(request, timeout=60) as response:
                status, raw = response.status, response.read()
        except urllib.error.HTTPError as error:
            status, raw = error.code, error.read()
        if status not in expected:
            raise AcceptanceError(f"{method} {path.split('?')[0]}: HTTP {status}, expected {expected}")
        if binary:
            return raw
        if not raw:
            return None
        parsed = json.loads(raw)
        return parsed.get("data", parsed)

    def login(self, username, password):
        self.request("/auth/login", "POST", {"username": username, "password": password}, form=True)
        return self.request("/auth/session")


CASES = {
    "lid": ("storage-lid-damaged.obj", "planar_patch_v1", {}),
    "holder": ("pen-holder-damaged.obj", "cylindrical_patch_v1", {}),
    "paperweight": ("paperweight-damaged.obj", "mirror_patch_v1", {
        "symmetryPlane": {"normal": [1, 0, 0], "offsetMm": 0, "source": "user_confirmed"}}),
    "ply": ("ply-open-box-ascii.ply", "planar_patch_v1", {}),
}


def wait_for(read, ready, failed, timeout, label):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = read()
        if failed(value):
            raise AcceptanceError(label + " failed")
        if ready(value):
            return value
        time.sleep(1)
    raise AcceptanceError(label + " timed out")


def require(condition, label):
    if not condition:
        raise AcceptanceError(label)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case", choices=list(CASES), action="append")
    parser.add_argument("--timeout", type=int, default=240)
    args = parser.parse_args()
    env = environment()
    base = env.get("WORKER_API_URL", "http://127.0.0.1:8080") + "/api/v1"
    admin = Session(base)
    run_id = uuid.uuid4().hex[:10]
    output = ROOT / ".run/acceptance" / run_id
    output.mkdir(parents=True, exist_ok=True)
    report = {"runId": run_id, "source": "REAL_LOCAL_SERVICES", "checks": [], "cases": [],
              "status": "RUNNING", "realScanningDeviceTested": False}

    def check(name):
        report["checks"].append({"name": name, "status": "PASS"})
        print("PASS " + name, flush=True)

    try:
        anonymous = Session(base)
        anonymous.request("/projects", expected=(401,))
        session = admin.login(env["APP_ADMIN_USERNAME"], env["APP_ADMIN_PASSWORD"])
        require(session["authenticated"] and session["role"] == "ADMIN", "Admin session missing")
        check("authenticated_session_and_unauthenticated_rejection")
        accounts = {}
        for suffix in ("editor", "reviewer", "viewer", "outsider"):
            username = "acc_" + run_id + "_" + suffix
            password = "Aa1!" + secrets.token_urlsafe(18)
            admin.request("/users", "POST", {
                "username": username, "displayName": "验收 " + suffix,
                "password": password, "role": "MEMBER",
            }, expected=(200, 201))
            account = Session(base)
            account.login(username, password)
            accounts[suffix] = (username, password, account)
        users = admin.request("/users?" + urllib.parse.urlencode({
            "q": "acc_" + run_id, "page": 1, "size": 2}))
        require(users["total"] == 4 and len(users["items"]) == 2, "User pagination/search failed")
        require(all("password" not in key.lower() for user in users["items"] for key in user),
                "User response exposes password material")
        accounts["editor"][2].request("/users", expected=(403,))
        check("users_create_search_pagination_and_admin_only_access")
        viewer_name, _, viewer = accounts["viewer"]
        admin.request("/users/" + viewer_name, "PATCH", {"enabled": False}, expected=(200, 204))
        stale = viewer.request("/auth/session", expected=(200, 401))
        require(not stale or not stale.get("authenticated", False), "Disabled account retained session")
        viewer.request("/projects", expected=(401,))
        admin.request("/users/" + viewer_name, "PATCH", {"enabled": True}, expected=(200, 204))
        new_password = "Bb2!" + secrets.token_urlsafe(18)
        admin.request("/users/" + viewer_name + "/reset-password", "POST",
                      {"password": new_password}, expected=(200, 204))
        viewer.cookies.clear()
        viewer.login(viewer_name, new_password)
        check("user_disable_revoke_enable_and_password_reset")
        project = admin.request("/projects", "POST", {
            "name": "正式闭环验收 " + run_id, "description": "合成缺损输入，实际在线分析与修复",
        }, expected=(201,))
        project_id = project["id"]
        report["projectId"] = project_id
        for suffix, role in (("editor", "EDITOR"), ("reviewer", "REVIEWER"), ("viewer", "VIEWER")):
            admin.request(f"/projects/{project_id}/members/{accounts[suffix][0]}", "PUT",
                          {"role": role}, expected=(200, 201, 204))
        outsider = accounts["outsider"][2]
        outsider.request("/projects/" + project_id, expected=(403, 404))
        editor, reviewer = accounts["editor"][2], accounts["reviewer"][2]
        roles = editor.request("/projects")
        require(any(p["id"] == project_id and p["currentRole"] == "EDITOR" for p in roles),
                "Project membership role missing")
        check("project_membership_and_cross_project_rejection")
        fixture_dir = ROOT / "backend/tests/fixtures/models"
        # Keep the original default cost envelope; PLY is an explicit additional acceptance case.
        for case in args.case or ["lid", "holder", "paperweight"]:
            report["activeCase"] = {"case": case, "stage": "upload"}
            filename, method, parameters = CASES[case]
            source = fixture_dir / filename
            up_axis = "Y" if case == "ply" else "Z"
            reviewer.request("/assets", "POST", multipart=({
                "projectId": project_id, "name": "评审员不可上传",
                "units": "mm", "upAxis": up_axis,
            }, source), expected=(403,))
            uploaded = editor.request("/assets", "POST", multipart=({
                "projectId": project_id, "name": "在线验收-" + case,
                "units": "mm", "upAxis": up_axis,
            }, source), expected=(200, 201, 202))
            asset_id = uploaded["id"]
            report["activeCase"].update(assetId=asset_id, stage="analysis")
            detail = wait_for(
                lambda: editor.request("/assets/" + asset_id),
                lambda a: any(v.get("analysis") for v in a["versions"]),
                lambda a: a.get("status") == "FAILED",
                args.timeout, "mesh analysis " + case,
            )
            version = next(v for v in detail["versions"] if v.get("analysis"))
            analysis = version["analysis"]
            require(analysis["kind"] == "MESH_ANALYSIS" and analysis["faceCount"] > 0,
                    "No actual mesh analysis")
            require(analysis["source"]["sha256"] == hashlib.sha256(source.read_bytes()).hexdigest(),
                    "Analysis input hash mismatch")
            require(analysis["hasGroundTruth"] is False, "Unprovided ground truth claimed")
            all_files = [f for v in detail["versions"] for f in v["files"]]
            original = next(f for f in all_files if f["sha256"] == analysis["source"]["sha256"])
            downloaded = editor.request("/files/" + original["id"] + "/content", binary=True)
            require(downloaded == source.read_bytes(), "Stored source differs from upload")
            outsider.request("/assets/" + asset_id, expected=(403, 404))
            outsider.request("/files/" + original["id"] + "/content", expected=(403, 404))
            viewer.request("/assets/" + asset_id + "/plans", "POST", {"goal": "无权操作"},
                           expected=(403,))
            preview = next(f for f in all_files if f["role"].lower() == "preview")
            preview_bytes = editor.request("/files/" + preview["id"] + "/content", binary=True)
            require(preview_bytes[:4] == b"glTF", "Preview is not a GLB")
            loops = analysis.get("boundaryLoops", [])
            require(len(loops) == 1, "Controlled acceptance input must have one intended missing boundary")
            context_path = f"/assets/{asset_id}/versions/{version['id']}/context"
            context = editor.request(context_path)
            editor.request(context_path, "PUT", {
                "revision": context["revision"],
                "selections": [{"boundaryLoopId": loops[0]["id"], "role": "REPAIR",
                                "name": "合成输入缺损",
                                "note": "此处为该受控fixture的人为缺损，不是功能开口。"}],
                "protectionNote": "保留全部已观测顶点和有向面；无真实原貌误差声明。",
            })
            goal = ("请基于实际分析规划修复，仅选择已登记的" + method +
                    "方法，保留现有几何。此为有明确前提的合成验收输入；证据不符必须拒绝。")
            if case == "paperweight":
                goal += "用户明确确认x=0为对称面，法向[1,0,0]指向缺失侧。"
            if case == "ply":
                goal += "本受控合成盒体缺失的是平面盖板面，已人工标记唯一边界为REPAIR；这不是开放式容器的功能开口。"
            plan = editor.request("/assets/" + asset_id + "/plans", "POST", {"goal": goal},
                                  expected=(200, 201, 202))
            report["activeCase"].update(planId=plan["id"], stage="planning")
            plan = wait_for(
                lambda: editor.request("/plans/" + plan["id"]),
                lambda p: bool(p.get("draft")),
                lambda p: p.get("status") == "FAILED",
                args.timeout, "Harness planning " + case,
            )
            draft = plan["draft"]
            report["activeCase"].update(strategy=draft["strategy"])
            require(draft["requiresHumanConfirmation"] is True, "Missing human confirmation")
            require(draft["strategy"] == method, "Planner did not select justified method for " + case)
            boundary_loops = analysis.get("boundaryLoops", [])
            if len(boundary_loops) == 1:
                parameters = parameters | {"boundaryLoopId": boundary_loops[0]["id"]}
            approval = {"assumptionsConfirmed": True, "parameters": parameters}
            job = editor.request("/plans/" + plan["id"] + "/approve", "POST", approval,
                                 expected=(200, 201, 202))
            report["activeCase"].update(taskId=job["id"], stage="repair")
            repeated = editor.request("/plans/" + plan["id"] + "/approve", "POST", approval,
                                      expected=(200, 201, 202))
            require(repeated["id"] == job["id"], "Duplicate approval created duplicate execution")
            task = wait_for(
                lambda: editor.request("/jobs/" + job["id"]),
                lambda t: t["status"] == "COMPLETED",
                lambda t: t["status"] in ("FAILED", "CANCELLED"),
                args.timeout, "actual mesh repair " + case,
            )
            detail = editor.request("/assets/" + asset_id)
            candidate = next(v for v in detail["versions"] if v["kind"] == "CANDIDATE")
            quality = candidate["quality"]
            require(quality["kind"] == "MESH_QUALITY", "No independent quality report")
            require(quality["observedVerticesMaxDeltaMm"] <= 1e-8 and
                    quality["observedFacesPreserved"] is True, "Observed geometry changed")
            require(quality["shapeAccuracy"] == "NOT_EVALUATED", "False shape accuracy claim")
            require(quality["patchFaceCount"] > 0, "No patch generated")
            require(quality["checksPassed"] is True, "Positive-case independent checks did not pass")
            require(quality["after"]["boundaryEdgeCount"] <
                    quality["before"]["boundaryEdgeCount"], "No boundary repair occurred")
            candidate_file = next(f for f in candidate["files"] if f["role"].lower() == "candidate")
            candidate_bytes = editor.request("/files/" + candidate_file["id"] + "/content",
                                             binary=True)
            require(hashlib.sha256(candidate_bytes).hexdigest() == candidate_file["sha256"],
                    "Candidate hash mismatch")
            require(candidate_bytes != downloaded, "Candidate simply repeats uploaded bytes")
            (output / (case + "-candidate.obj")).write_bytes(candidate_bytes)
            (output / (case + "-quality.json")).write_text(
                json.dumps(quality, ensure_ascii=False, indent=2))
            decision = {"candidateVersionId": candidate["id"], "decision": "ADOPT",
                        "note": "合成输入正式链路验收；无真实扫描或原貌精度声明。"}
            report["activeCase"].update(candidateVersionId=candidate["id"], stage="review")
            editor.request("/assets/" + asset_id + "/decisions", "POST", decision,
                           expected=(403,))
            reviewer.request("/assets/" + asset_id + "/decisions", "POST", decision,
                             expected=(200, 201))
            archives = reviewer.request("/archives?" + urllib.parse.urlencode({
                "projectId": project_id, "q": case, "page": 1, "size": 20}))
            require(archives["total"] >= 1, "No persisted archive")
            archive = archives["items"][0]
            manifest = reviewer.request("/archives/" + archive["id"] + "/manifest", binary=True)
            require(bool(json.loads(manifest)), "Archive manifest is empty or invalid")
            (output / (case + "-manifest.json")).write_bytes(manifest)
            zip_bytes = reviewer.request("/archives/" + archive["id"] + "/export", binary=True)
            with zipfile.ZipFile(io.BytesIO(zip_bytes)) as delivery:
                require(json.loads(delivery.read("manifest.json")) == json.loads(manifest),
                        "ZIP manifest differs from frozen archive")
                index = json.loads(delivery.read("bundle-index.json"))
                require(bool(index["files"]), "Archive ZIP has no model files")
                for item in index["files"]:
                    path = item["path"]
                    require(not path.startswith("/") and ".." not in path.split("/"),
                            "Unsafe archive ZIP path")
                    data = delivery.read(path)
                    require(len(data) == item["byteSize"] and
                            hashlib.sha256(data).hexdigest() == item["sha256"],
                            "Archive ZIP file hash or size differs")
            (output / (case + "-delivery.zip")).write_bytes(zip_bytes)
            report["cases"].append({
                "case": case, "assetId": asset_id, "planId": plan["id"], "taskId": job["id"],
                "candidateVersionId": candidate["id"], "archiveId": archive["id"],
                "taskStatus": task["status"],
                "inputSha256": analysis["source"]["sha256"], "candidateSha256": candidate_file["sha256"],
                "strategy": draft["strategy"], "status": "PASS",
                "zipFileCount": len(index["files"]), "zipSha256": hashlib.sha256(zip_bytes).hexdigest(),
            })
            check("real_upload_analysis_harness_repair_review_archive_" + case)
            report["activeCase"].update(stage="complete")
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["error"] = str(error) if isinstance(error, AcceptanceError) else type(error).__name__
        raise
    finally:
        report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        print("Acceptance evidence: " + str(output), flush=True)


if __name__ == "__main__":
    main()
