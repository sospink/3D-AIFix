#!/usr/bin/env python3
"""Runs inside the isolated recovery network; no source credentials or values are logged."""
import hashlib
import http.cookiejar
import io
import json
import os
import struct
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
import zlib


def main():
    cookies = http.cookiejar.CookieJar()
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cookies),
                                      urllib.request.ProxyHandler({}))
    base = "http://web/api/v1"

    def call(path, method="GET", body=None, form=False, binary=False, multipart=None):
        headers = {}
        data = None
        if method != "GET":
            csrf = call("/auth/csrf")
            headers[csrf["headerName"]] = csrf["token"]
        if multipart is not None:
            fields, filename, content, mime = multipart
            boundary = "ReformIsolatedProbe"
            blocks = [(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n"
                       f"{value}\r\n").encode() for name, value in fields.items()]
            blocks.extend([
                (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; "
                 f"filename=\"{filename}\"\r\nContent-Type: {mime}\r\n\r\n").encode(),
                content, f"\r\n--{boundary}--\r\n".encode(),
            ])
            data = b"".join(blocks)
            headers["Content-Type"] = "multipart/form-data; boundary=" + boundary
        elif body is not None:
            data = (urllib.parse.urlencode(body).encode() if form else
                    json.dumps(body).encode())
            headers["Content-Type"] = ("application/x-www-form-urlencoded" if form
                                       else "application/json")
        request = urllib.request.Request(base + path, data=data, headers=headers, method=method)
        with client.open(request, timeout=30) as response:
            raw = response.read()
        if not raw:
            return None
        return raw if binary else json.loads(raw)["data"]

    deadline = time.monotonic() + 90
    while True:
        try:
            with client.open("http://web/", timeout=3) as response:
                html = response.read().decode()
            if "RE:FORM" not in html or "/assets/" not in html:
                raise RuntimeError("Container Web did not serve the built application")
            anonymous = call("/auth/session")
            if anonymous.get("authenticated"):
                raise RuntimeError("Container unexpectedly granted anonymous authentication")
            break
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if time.monotonic() >= deadline:
                raise RuntimeError("Container Web/API startup timeout") from None
            time.sleep(1)
    call("/auth/login", "POST", {"username": os.environ["PROBE_USERNAME"],
                                 "password": os.environ["PROBE_PASSWORD"]}, form=True)
    session = call("/auth/session")
    if not session.get("authenticated") or session.get("role") != "ADMIN":
        raise RuntimeError("Restored administrator cannot authenticate")
    projects = call("/projects")
    if not projects:
        raise RuntimeError("Restored projects missing")
    restored_archive = None
    for project in projects:
        records = call("/archives?" + urllib.parse.urlencode(
            {"projectId": project["id"], "page": 1, "size": 1}))
        if records["items"]:
            restored_archive = records["items"][0]["id"]
            break
    if not restored_archive:
        raise RuntimeError("No restored archive available for object-access validation")
    archive_zip = call("/archives/" + restored_archive + "/export", binary=True)
    with zipfile.ZipFile(io.BytesIO(archive_zip)) as bundle:
        index = json.loads(bundle.read("bundle-index.json"))
        for item in index["files"]:
            value = bundle.read(item["path"])
            if len(value) != item["byteSize"] or hashlib.sha256(value).hexdigest() != item["sha256"]:
                raise RuntimeError("Restored archive file checksum mismatch")

    test_project = call("/projects", "POST", {
        "name": "隔离容器联通验证",
        "description": "仅在恢复沙箱创建，验证容器Worker，不触及源数据库或模型推理。",
    })
    policy = call("/projects/" + test_project["id"] + "/download-policy")
    categories = {"SOURCE", "WORKING", "CANDIDATE", "REPORT", "REFERENCE", "ARCHIVE"}
    if policy["revision"] != 0 or set(policy["effective"]) != categories or not all(policy["effective"].values()):
        raise RuntimeError("Container file-policy schema/defaults differ")
    # Real Web -> Java -> S3 -> Worker -> Java -> file-download path. This small
    # synthetic tetrahedron has an intentionally missing face, not a repaired
    # historical fixture or a claimed hardware scan.
    model = b"v 0 0 0\nv 10 0 0\nv 0 10 0\nv 0 0 10\nf 1 3 2\nf 1 2 4\nf 1 4 3\n"
    uploaded = call("/assets", "POST", multipart=({
        "projectId": test_project["id"], "name": "容器合成缺面四面体",
        "units": "mm", "upAxis": "Y",
    }, "container-open-tetrahedron.obj", model, "application/octet-stream"))
    deadline = time.monotonic() + 90
    while True:
        asset = call("/assets/" + uploaded["id"])
        version = next((value for value in asset["versions"]
                        if value["id"] == asset["currentVersionId"] and value.get("analysis")), None)
        if version:
            break
        if asset["status"] == "FAILED" or time.monotonic() >= deadline:
            raise RuntimeError("Container actual mesh analysis did not complete")
        time.sleep(1)
    analysis = version["analysis"]
    if (analysis["vertexCount"] != 4 or analysis["faceCount"] != 3
            or analysis["boundaryEdgeCount"] != 3
            or analysis["bounds"]["dimensions"] != [10.0, 10.0, 10.0]
            or analysis["source"]["sha256"] != hashlib.sha256(model).hexdigest()):
        raise RuntimeError("Container actual mesh analysis differs from synthetic input")
    roles = set()
    for file in version["files"]:
        roles.add(file["role"])
        url = file["contentUrl"]
        if not url.startswith("/api/v1/"):
            raise RuntimeError("Container model-file URL escaped the authenticated API")
        value = call(url.removeprefix("/api/v1"), binary=True)
        if len(value) != file["byteSize"] or hashlib.sha256(value).hexdigest() != file["sha256"]:
            raise RuntimeError("Container actual mesh artifact checksum mismatch")
    if not {"canonical", "preview", "report"}.issubset(roles):
        raise RuntimeError("Container mesh analysis lacks canonical/preview/report")

    # The isolated environment deliberately has no usable external model and
    # must not advertise the optional image route. Still exercise V8 through
    # genuine reference-image persistence and its explicit-disabled gate.
    capability = call("/system/resources")["referenceVision"]
    if capability["available"] or capability["enabled"]:
        raise RuntimeError("Isolated container unexpectedly enabled external image inference")
    def png_chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    png = (b"\x89PNG\r\n\x1a\n"
           + png_chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 2, 8, 2, 0, 0, 0))
           + png_chunk(b"IDAT", zlib.compress((b"\0" + b"\xff\0\0" * 2) * 2))
           + png_chunk(b"IEND", b""))
    prefix = "/assets/" + uploaded["id"] + "/versions/" + version["id"]
    context = call(prefix + "/references", "POST", multipart=({
        "revision": "0", "title": "容器合成红图", "description": "只测持久化与默认关闭门禁",
    }, "container-red.png", png, "image/png"))
    reference = context["references"][0]
    try:
        call(prefix + "/references/" + reference["id"] + "/vision-requests", "POST", {
            "revision": context["revision"], "consent": True,
            "idempotencyKey": "isolated_disabled_vision_probe",
            "expectedProvider": "proxy", "expectedModel": capability["model"],
        })
    except urllib.error.HTTPError as error:
        if error.code != 503:
            raise RuntimeError("Container optional-image disabled gate returned unexpected status") from None
    else:
        raise RuntimeError("Container optional-image disabled gate queued a paid task")
    if call(prefix + "/vision-requests")["total"] != 0:
        raise RuntimeError("Container disabled-image request created a task history")
    job = call("/jobs", "POST", {"type": "SYSTEM_PROBE",
                                "payload": {"projectId": test_project["id"],
                                            "reason": "isolated-container-smoke"}})
    deadline = time.monotonic() + 60
    while True:
        result = call("/jobs/" + job["id"])
        if result["status"] == "COMPLETED":
            break
        if result["status"] in ("FAILED", "CANCELLED") or time.monotonic() >= deadline:
            raise RuntimeError("Container CPU worker probe did not complete")
        time.sleep(1)
    measured = result.get("result", result.get("result_json", {}))
    if isinstance(measured, str):
        measured = json.loads(measured)
    if measured.get("kind") != "SYSTEM_PROBE":
        raise RuntimeError("Container worker did not publish actual probe result")
    status = call("/system/status")
    if status.get("database") != "UP" or status.get("storage") != "UP":
        raise RuntimeError("Container dependencies are not healthy")
    if status.get("worker") != "UP" or status.get("harness") != "UP":
        raise RuntimeError("Container execution runners are not registered")
    call("/auth/logout", "POST", {})
    if call("/auth/session").get("authenticated"):
        raise RuntimeError("Container logout did not invalidate session")
    print(json.dumps({"status": "PASS", "webBuildServed": True,
                      "anonymousRejected": True, "restoredLogin": True,
                      "restoredProjectCount": len(projects), "archiveId": restored_archive,
                      "archiveFilesVerified": len(index["files"]),
                      "meshAssetId": uploaded["id"], "meshVertexCount": analysis["vertexCount"],
                      "meshFaceCount": analysis["faceCount"], "meshBoundaryEdges": analysis["boundaryEdgeCount"],
                      "meshArtifactsVerified": len(version["files"]),
                      "filePolicyDefaultsVerified": True, "optionalVisionDisabledGateVerified": True,
                      "cpuTaskId": job["id"], "cpuTaskState": result["status"],
                      "harnessRegistered": True, "modelCallsMade": False,
                      "logoutVerified": True}))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Avoid printing HTTP exceptions or environment-derived authentication information.
        print(json.dumps({"status": "FAIL", "errorType": type(error).__name__}))
        raise SystemExit(1) from None
