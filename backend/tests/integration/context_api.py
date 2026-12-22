#!/usr/bin/env python3
"""Independent real context/reference API checks; no model calls or direct DB writes."""
from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import secrets
import struct
import sys
import time
import uuid
import zlib

from negative_api import Client, Failure, decoded, ensure

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from dev import environment  # noqa: E402


# A genuine 2x2 black JPEG encoded by javax.imageio.ImageIO, not a reference object.
JPEG = base64.b64decode(
    "/9j/4AAQSkZJRgABAgAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8U"
    "HRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgN"
    "DRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIy"
    "MjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAw"
    "QFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEI"
    "I0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNk"
    "ZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLD"
    "xMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQ"
    "EBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJB"
    "UQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZH"
    "SElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaan"
    "qKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oA"
    "DAMBAAIRAxEAPwD5/ooooA//2Q=="
)


def png(width=2, height=2, *, full_data=True):
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF))

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    # Oversized headers deliberately omit pixel allocation: the server must reject
    # image dimensions before decoding large images.
    raw = (b"\0" + b"\x20\x30\x40" * width) * height if full_data else b"\0"
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def wait_analysis(client, asset_id, timeout=120):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        asset = decoded(client.call("GET", "/assets/" + asset_id))
        if asset["status"] == "FAILED":
            raise Failure("Actual uploaded mesh analysis failed")
        version = next((item for item in asset["versions"]
                        if item["id"] == asset["currentVersionId"]
                        and item.get("analysis")), None)
        if version:
            return asset, version
        time.sleep(.5)
    raise Failure("Actual uploaded mesh analysis timed out")


def main():
    config = environment()
    base = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    run_id = uuid.uuid4().hex[:10]
    output = ROOT / ".run/context-negative" / run_id
    output.mkdir(parents=True, exist_ok=True)
    clients = []
    report = {
        "runId": run_id, "source": "INDEPENDENT_REAL_CONTEXT_API",
        "modelCallsMade": False, "databaseWritesThroughApiOnly": True,
        "checks": [], "status": "RUNNING",
        "notTested": [
            "real_model_planning_and_stale_plan_approval",
            "execution_and_archive_snapshot_immutability",
            "arbitrary_spatial_selection_or_image_recognition",
        ],
    }

    def client():
        result = Client(base)
        clients.append(result)
        return result

    def passed(name):
        report["checks"].append({"name": name, "status": "PASS"})
        print("PASS " + name, flush=True)

    try:
        admin = client()
        admin.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        people = {}
        for label in ("editor", "reviewer", "viewer", "outsider"):
            username = "ctx_" + run_id + "_" + label
            password = "C9!" + secrets.token_urlsafe(20)
            admin.call("POST", "/users", expected=(201,), json_body={
                "username": username, "displayName": "上下文验收 " + label,
                "password": password, "role": "MEMBER",
            })
            account = client()
            account.login(username, password)
            people[label] = {"username": username, "client": account}
        project = decoded(admin.call("POST", "/projects", expected=(201,), json_body={
            "name": "上下文独立验收 " + run_id,
            "description": "合成模型与纯色测试图片，仅验证API存储、权限和版本行为。",
        }))
        project_id = project["id"]
        report["projectId"] = project_id
        for label in ("editor", "reviewer", "viewer"):
            admin.call("PUT", f"/projects/{project_id}/members/{people[label]['username']}",
                       json_body={"role": label.upper()})
        editor = people["editor"]["client"]
        viewer = people["viewer"]["client"]
        reviewer = people["reviewer"]["client"]
        outsider = people["outsider"]["client"]
        anonymous = client()
        fixture = ROOT / "backend/tests/fixtures/models/storage-lid-damaged.obj"
        source = fixture.read_bytes()
        uploaded = decoded(editor.call("POST", "/assets", expected=(201,), data={
            "projectId": project_id, "name": "上下文测试盖板", "units": "mm", "upAxis": "Z",
        }, files={"file": (fixture.name, source, "application/octet-stream")}))
        asset_id = uploaded["id"]
        report["assetId"] = asset_id
        asset, version = wait_analysis(editor, asset_id)
        version_id = version["id"]
        report["versionId"] = version_id
        ensure(version["analysis"]["source"]["sha256"] == hashlib.sha256(source).hexdigest(),
               "Analysis source differs from actual fixture upload")
        boundary = version["analysis"]["boundaryLoops"][0]["id"]
        prefix = f"/assets/{asset_id}/versions/{version_id}"
        current = decoded(editor.call("GET", prefix + "/context"))
        ensure(current["revision"] == 0 and current["references"] == [], "Initial bundle is not empty")
        ensure(current["selectionContext"]["assetVersionId"] == version_id
               and current["selectionContext"]["preserveObservedGeometry"] is True
               and current["selectionContext"]["source"] == "USER_PROVIDED",
               "Initial context provenance or observed-geometry protection missing")
        passed("actual_upload_analysis_and_version_bound_empty_context")

        anonymous.call("GET", prefix + "/context", expected=(401,))
        outsider.call("GET", prefix + "/context", expected=(403, 404))
        editor.call("PUT", prefix + "/context", expected=(403,), csrf=False,
                    json_body={"revision": 0, "selections": [], "protectionNote": ""})
        for account in (viewer, reviewer):
            readonly = decoded(account.call("GET", prefix + "/context"))
            ensure(readonly["readOnly"] is True, "Read-only role received editable context metadata")
            account.call("PUT", prefix + "/context", expected=(403,), json_body={
                "revision": 0, "selections": [], "protectionNote": "forbidden",
            })
            account.call("POST", prefix + "/references", expected=(403,), json_body={
                "revision": 0, "kind": "NOTE", "title": "forbidden", "description": "forbidden",
            })
        passed("authentication_csrf_and_read_only_roles")

        selection = {"boundaryLoopId": boundary, "role": "REPAIR",
                     "name": "独立测试缺口", "note": "合成输入，不作为真实扫描精度依据。"}
        current = decoded(editor.call("PUT", prefix + "/context", json_body={
            "revision": 0, "selections": [selection], "protectionNote": "保留已有顶点和面。",
        }))
        ensure(current["revision"] == 1 and current["selectionContext"]["selections"] == [selection],
               "Saved boundary annotation did not persist")
        current = decoded(admin.call("GET", prefix + "/context"))
        ensure(current["selectionContext"]["protectionNote"] == "保留已有顶点和面。",
               "Saved protection explanation missing")
        editor.call("PUT", prefix + "/context", expected=(409,), json_body={
            "revision": 0, "selections": [], "protectionNote": "stale",
        })
        for revision in (None, -1, 1.5, True, "1"):
            editor.call("PUT", prefix + "/context", expected=(400,), json_body={
                "revision": revision, "selections": [], "protectionNote": "",
            })
        editor.call("PUT", prefix + "/context", expected=(400,), json_body={"selections": []})
        ensure(decoded(editor.call("GET", prefix + "/context"))["revision"] == 1,
               "Rejected revision request changed context")
        passed("saved_boundary_protection_and_strict_revision_conflicts")

        invalid_selections = [
            [selection, dict(selection, role="OPENING")],
            [dict(selection, boundaryLoopId="B999999")],
            [dict(selection, role="FAKE")],
            [dict(selection, name="x" * 81)],
            [dict(selection, triangles=[1, 2, 3])],
            [None],
        ]
        for selections in invalid_selections:
            editor.call("PUT", prefix + "/context", expected=(400,), json_body={
                "revision": 1, "selections": selections, "protectionNote": "",
            })
        opening = dict(selection, role="OPENING", name="人工确认开口", note="保持开放。")
        current = decoded(editor.call("PUT", prefix + "/context", json_body={
            "revision": 1, "selections": [opening], "protectionNote": "保留已有面。",
        }))
        ensure(current["selectionContext"]["selections"] == [opening], "OPENING did not persist")
        current = decoded(editor.call("PUT", prefix + "/context", json_body={
            "revision": current["revision"], "selections": [selection], "protectionNote": "保留已有面。",
        }))
        passed("actual_boundary_roles_are_exclusive_validated_and_persisted")

        expected_revision = current["revision"]
        def concurrent_save(account, note):
            return account.call("PUT", prefix + "/context", expected=(200, 409), json_body={
                "revision": expected_revision, "selections": [selection], "protectionNote": note,
            }).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(concurrent_save, editor, "并发修改 A")
            second = pool.submit(concurrent_save, admin, "并发修改 B")
            statuses = sorted([first.result(), second.result()])
        ensure(statuses == [200, 409], "Concurrent same-revision writes both succeeded or failed")
        current = decoded(editor.call("GET", prefix + "/context"))
        ensure(current["revision"] == expected_revision + 1, "Concurrent writes incremented twice")
        passed("concurrent_same_revision_has_exactly_one_winner")

        def add_reference(kind, title, description="", dimensions=None, expected=(200,)):
            return editor.call("POST", prefix + "/references", expected=expected, json_body={
                "revision": current["revision"], "kind": kind, "title": title,
                "description": description, "dimensions": dimensions or [],
            })
        current = decoded(add_reference("NOTE", "人工文字依据", "这是API联调文字，不是模型实测。"))
        note_id = current["references"][-1]["id"]
        dimensions = [{"label": "联调宽度", "value": 64, "unit": "mm"},
                      {"label": "联调高度", "value": .3, "unit": "cm"}]
        current = decoded(add_reference("DIMENSION", "人工尺寸声明", "不改变几何。", dimensions))
        dimension_id = current["references"][-1]["id"]
        ensure(current["references"][-1]["dimensions"] == dimensions, "Dimensions not persisted")
        for reference in current["references"]:
            ensure(reference["source"] == "USER_PROVIDED"
                   and reference["visualAnalysisPerformed"] is False
                   and reference["assetVersionId"] == version_id,
                   "Reference provenance or version is incorrect")
        for body in (
            {"kind": "NOTE", "title": "空文本", "description": ""},
            {"kind": "DIMENSION", "title": "无尺寸", "description": ""},
            {"kind": "DIMENSION", "title": "非法尺寸", "dimensions": [
                {"label": "width", "value": 0, "unit": "mm"}]},
            {"kind": "DIMENSION", "title": "非法单位", "dimensions": [
                {"label": "width", "value": 1, "unit": "in"}]},
            {"kind": "DIMENSION", "title": "布尔尺寸", "dimensions": [
                {"label": "width", "value": True, "unit": "mm"}]},
            {"kind": "DIMENSION", "title": "尺寸过多", "dimensions": dimensions * 7},
            {"kind": "IMAGE", "title": "禁止外链", "description": "https://example.invalid/a.png"},
        ):
            editor.call("POST", prefix + "/references", expected=(400,),
                        json_body={"revision": current["revision"]} | body)
        current = decoded(editor.call("PATCH", prefix + "/references/" + note_id, json_body={
            "revision": current["revision"], "title": "更新的文字依据",
            "description": "更新后仍为人工输入。",
        }))
        ensure(next(item for item in current["references"] if item["id"] == note_id)["title"]
               == "更新的文字依据", "Reference edit missing")
        passed("note_dimension_crud_and_user_provided_provenance")

        image_refs = []
        for filename, data, content_type in (
            ("test-grid.png", png(), "image/png"),
            ("test-black.jpg", JPEG, "image/jpeg"),
        ):
            before = {item["id"] for item in current["references"]}
            current = decoded(editor.call("POST", prefix + "/references", data={
                "revision": str(current["revision"]), "title": filename,
                "description": "纯色API图片联调样本，不是真实物品参考。",
            }, files={"file": (filename, data, content_type)}))
            reference = next(item for item in current["references"] if item["id"] not in before)
            meta = reference["file"]
            ensure(meta["width"] == 2 and meta["height"] == 2
                   and meta["sha256"] == hashlib.sha256(data).hexdigest()
                   and meta["byteSize"] == len(data), "Decoded image metadata differs")
            path = meta["contentUrl"].removeprefix("/api/v1")
            response = viewer.call("GET", path)
            ensure(response.content == data, "Authorized image bytes differ")
            ensure(response.headers["x-content-type-options"] == "nosniff"
                   and response.headers["content-type"].startswith(content_type),
                   "Image response content headers missing")
            download = viewer.call("GET", path + "?download=true")
            ensure("attachment" in download.headers["content-disposition"],
                   "Image download is not an attachment")
            outsider.call("GET", path, expected=(403, 404))
            anonymous.call("GET", path, expected=(401,))
            image_refs.append((reference, data, path))
        passed("actual_png_jpeg_decode_hash_authorized_preview_download")

        invalid_images = [
            ("fake.png", b"<html>not an image</html>", "image/png", (400,)),
            ("vector.svg", b"<svg/>", "image/svg+xml", (400,)),
            ("mismatch.jpg", png(), "image/jpeg", (400,)),
            ("truncated.png", png()[:-8], "image/png", (400,)),
            ("trailing.png", png() + b"<script/>", "image/png", (400,)),
            ("too-wide.png", png(8193, 1, full_data=False), "image/png", (400,)),
            ("too-many-pixels.png", png(5000, 5000, full_data=False), "image/png", (400,)),
            ("too-large.png", png() + b"\0" * (8 * 1024 * 1024), "image/png", (413,)),
        ]
        revision = current["revision"]
        for filename, data, content_type, expected in invalid_images:
            editor.call("POST", prefix + "/references", expected=expected, data={
                "revision": str(revision), "title": "应拒绝 " + filename,
            }, files={"file": (filename, data, content_type)})
        ensure(decoded(editor.call("GET", prefix + "/context"))["revision"] == revision,
               "Rejected image upload changed context revision")
        passed("invalid_spoofed_truncated_oversized_images_rejected_without_mutation")

        other = decoded(editor.call("POST", "/assets", expected=(201,), data={
            "projectId": project_id, "name": "跨资产边界测试", "units": "mm", "upAxis": "Z",
        }, files={"file": (fixture.name, source, "application/octet-stream")}))
        other_asset, other_version = wait_analysis(editor, other["id"])
        report["otherAssetId"] = other_asset["id"]
        wrong_prefix = f"/assets/{other_asset['id']}/versions/{version_id}"
        admin.call("GET", wrong_prefix + "/context", expected=(404,))
        admin.call("PUT", wrong_prefix + "/context", expected=(404,), json_body={
            "revision": current["revision"], "selections": [], "protectionNote": "",
        })
        admin.call("GET", f"/assets/{asset_id}/versions/{other_version['id']}/context",
                   expected=(404,))
        foreign_image = (f"/assets/{other_asset['id']}/versions/{other_version['id']}"
                         "/references/" + image_refs[0][0]["id"] + "/content")
        admin.call("GET", foreign_image, expected=(404,))
        passed("cross_asset_version_and_reference_binding_cannot_be_mixed")

        current = decoded(editor.call("DELETE", prefix + "/references/" + note_id
                                      + "?revision=" + str(current["revision"])))
        current = decoded(editor.call("DELETE", prefix + "/references/" + dimension_id
                                      + "?revision=" + str(current["revision"])))
        reference, image, content_path = image_refs[0]
        deleted_revision = current["revision"]
        current = decoded(editor.call("DELETE", prefix + "/references/" + reference["id"]
                                      + "?revision=" + str(deleted_revision)))
        ensure(all(item["id"] != reference["id"] for item in current["references"]),
               "Deleted image still present in current references")
        ensure(viewer.call("GET", content_path).content == image,
               "Soft deletion destroyed retained historical image bytes")
        editor.call("PATCH", prefix + "/references/" + reference["id"], expected=(404,),
                    json_body={"revision": current["revision"], "title": "must not revive"})
        editor.call("DELETE", prefix + "/references/" + reference["id"]
                    + "?revision=" + str(deleted_revision), expected=(409,))
        report["retainedImageUrl"] = "/api/v1" + content_path
        passed("current_reference_removal_retains_authorized_original_image")

        while len(current["references"]) < 12:
            current = decoded(add_reference("NOTE", "限额测试 " + str(len(current["references"])),
                                            "独立验收样本。"))
        limit_revision = current["revision"]
        add_reference("NOTE", "第13条应拒绝", "超过每版本数量限制。", expected=(400,))
        ensure(decoded(editor.call("GET", prefix + "/context"))["revision"] == limit_revision,
               "Reference count rejection changed context")
        current = decoded(editor.call("DELETE", prefix + "/references/"
                                      + current["references"][-1]["id"]
                                      + "?revision=" + str(limit_revision)))
        current = decoded(add_reference("NOTE", "删除后名额可用", "上限按当前有效资料计算。"))
        ensure(len(current["references"]) == 12, "Reference slot not reusable after soft removal")
        passed("twelve_reference_limit_and_soft_deleted_slot_reuse")

        old_revision = current["revision"]
        new_source = decoded(editor.call("POST", "/assets/" + asset_id + "/versions",
                                        expected=(201,), data={"units": "mm", "upAxis": "Z"},
                                        files={"file": (fixture.name, source,
                                                        "application/octet-stream")}))
        wait_analysis(editor, asset_id)
        historical = decoded(editor.call("GET", prefix + "/context"))
        ensure(historical["readOnly"] is True and historical["revision"] == old_revision
               and len(historical["references"]) == 12, "Historical context changed or editable")
        editor.call("PUT", prefix + "/context", expected=(409,), json_body={
            "revision": old_revision, "selections": [], "protectionNote": "must not rewrite old version",
        })
        editor.call("POST", prefix + "/references", expected=(409,), json_body={
            "revision": old_revision, "kind": "NOTE", "title": "no", "description": "no",
        })
        ensure(viewer.call("GET", content_path).content == image,
               "New model version destroyed earlier reference image")
        report["newSourceVersionId"] = new_source["id"]
        passed("new_model_version_preserves_read_only_historical_context_and_images")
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
        print("Context API evidence: " + str(output), flush=True)


if __name__ == "__main__":
    main()
