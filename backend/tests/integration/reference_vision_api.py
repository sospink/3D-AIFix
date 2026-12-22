#!/usr/bin/env python3
"""Real optional image-understanding acceptance: one synthetic image/model request.

Creates an isolated test project via the public API. Does not fabricate results,
write the DB directly, replay failed paid tasks, or alter existing projects.
"""
from __future__ import annotations

import argparse
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import secrets
import struct
import sys
import time
import uuid
import zlib

from context_api import wait_analysis
from negative_api import Client, decoded, ensure

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from dev import environment  # noqa: E402


def red_png():
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff))
    header = struct.pack(">IIBBBBB", 64, 64, 8, 2, 0, 0, 0)
    pixels = (b"\0" + b"\xff\0\0" * 64) * 64
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b""))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-model-call", action="store_true",
                        help="Consent to send only the generated 64px red image to the configured proxy.")
    args = parser.parse_args()
    if not args.allow_model_call:
        parser.error("Explicit --allow-model-call is required; there is no automatic paid retry.")
    config = environment()
    base = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    run_id = uuid.uuid4().hex[:10]
    output = ROOT / ".run/reference-vision-negative" / run_id
    output.mkdir(parents=True)
    clients, people = [], {}
    report = {
        "runId": run_id, "source": "INDEPENDENT_REAL_REFERENCE_VISION_API",
        "modelRequestsCreated": 0, "imageSource": "SYNTHETIC_RED_64PX_PNG",
        "databaseWritesThroughApiOnly": True, "workerResultsSynthesized": False,
        "status": "RUNNING", "checks": [],
        "notTested": ["accuracy_on_real_customer_images", "gpu_or_3d_generation",
                      "inflight_remote_provider_cancellation_or_billing",
                      "browser_interaction", "server_process_crash_injection"],
    }

    def client():
        value = Client(base)
        clients.append(value)
        return value

    def save():
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))

    def passed(name, **evidence):
        report["checks"].append({"name": name, "status": "PASS", **evidence})
        save()
        print("PASS " + name, flush=True)

    admin = None
    try:
        admin = client()
        admin.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        resources = decoded(admin.call("GET", "/system/resources"))
        capability = resources["referenceVision"]
        ensure(capability["enabled"] and capability["available"]
               and capability["provider"] == "proxy" and capability["proxyImageSupported"],
               "Optional proxy image feature is not explicitly enabled/confirmed")
        project = decoded(admin.call("POST", "/projects", expected=(201,), json_body={
            "name": "参考图理解独立验收 " + run_id,
            "description": "合成红图与盖板；仅验证授权、真实SDK调用与人工引用，不验证图片准确率。",
        }))
        project_id = project["id"]
        report["projectId"] = project_id
        for role in ("editor", "viewer", "outsider"):
            username = "vis_" + run_id + "_" + role
            password = "V9!" + secrets.token_urlsafe(20)
            admin.call("POST", "/users", expected=(201,), json_body={
                "username": username, "displayName": "识图独立验收 " + role,
                "password": password, "role": "MEMBER",
            })
            account = client()
            account.login(username, password)
            people[role] = {"username": username, "client": account}
            if role != "outsider":
                admin.call("PUT", f"/projects/{project_id}/members/{username}",
                           json_body={"role": role.upper()})
        editor, viewer, outsider = (people[role]["client"] for role in
                                    ("editor", "viewer", "outsider"))
        source = (ROOT / "backend/tests/fixtures/models/storage-lid-damaged.obj").read_bytes()
        asset = decoded(editor.call("POST", "/assets", expected=(201,), data={
            "projectId": project_id, "name": "识图合成盖板 " + run_id,
            "units": "mm", "upAxis": "Z",
        }, files={"file": ("vision-lid.obj", source, "application/octet-stream")}))
        actual, version = wait_analysis(editor, asset["id"])
        asset_id, version_id = actual["id"], version["id"]
        prefix = f"/assets/{asset_id}/versions/{version_id}"
        report.update(assetId=asset_id, versionId=version_id)
        image = red_png()
        context = decoded(editor.call("POST", prefix + "/references", data={
            "revision": "0", "title": "纯红合成图片", "description": "只用作识图管线验收",
        }, files={"file": ("synthetic-red.png", image, "image/png")}))
        reference = next(item for item in context["references"] if item["kind"] == "IMAGE")
        reference_id, revision = reference["id"], context["revision"]
        path = prefix + f"/references/{reference_id}/vision-requests"
        history_path = prefix + "/vision-requests"
        body = {"revision": revision, "consent": True, "idempotencyKey": uuid.uuid4().hex,
                "expectedProvider": capability["provider"], "expectedModel": capability["model"]}
        report["sourceSha256"] = hashlib.sha256(image).hexdigest()
        passed("actual_upload_analysis_and_bound_reference_image", contextRevision=revision)

        anonymous = client()
        anonymous.call("GET", history_path, expected=(401,))
        outsider.call("GET", history_path, expected=(403, 404))
        viewer.call("POST", path, expected=(403,), json_body=body)
        outsider.call("POST", path, expected=(403, 404), json_body=body)
        editor.call("POST", path, expected=(403,), json_body=body, csrf=False)
        for key, value in (("consent", False), ("consent", "true"), ("revision", True),
                           ("revision", str(revision)), ("idempotencyKey", "short")):
            invalid = dict(body)
            invalid[key] = value
            editor.call("POST", path, expected=(400,), json_body=invalid)
        editor.call("POST", path, expected=(400,), json_body=body | {"extra": 1})
        editor.call("POST", path, expected=(409,), json_body=body | {"revision": revision + 1})
        editor.call("POST", path, expected=(409,), json_body=body | {"expectedModel": "changed-after-consent"})
        ensure(decoded(editor.call("GET", history_path))["total"] == 0,
               "Rejected requests unexpectedly queued a paid job")
        passed("consent_strict_schema_revision_roles_cross_project_and_csrf")

        request = decoded(editor.call("POST", path, expected=(201,), json_body=body))
        report.update(requestId=request["id"], taskId=request["taskId"], modelRequestsCreated=1)
        save()
        replay = decoded(editor.call("POST", path, expected=(201,), json_body=body))
        ensure(replay["id"] == request["id"] and replay["taskId"] == request["taskId"],
               "Idempotent create produced another request/task")
        editor.call("POST", path, expected=(409,), json_body=body | {"revision": revision + 1})
        ensure(decoded(editor.call("GET", history_path))["total"] == 1,
               "Exactly one real model request was not preserved")
        passed("explicit_single_image_request_and_idempotent_unknown_response_replay")

        request_path = "/vision-requests/" + request["id"]
        deadline = time.monotonic() + 180
        while True:
            result = decoded(editor.call("GET", request_path))
            if result["status"] in ("COMPLETED", "FAILED", "CANCELLED"):
                break
            ensure(time.monotonic() < deadline, "Real image-understanding task timed out")
            time.sleep(1)
        report["terminalStatus"] = result["status"]
        report["errorCode"] = result.get("errorCode")
        save()
        ensure(result["status"] == "COMPLETED", "Actual SDK vision task failed; do not automatically retry")
        normalized = result["normalization"]
        ensure(result["sourceSha256"] == report["sourceSha256"]
               and normalized["mimeType"] == "image/jpeg"
               and 0 < normalized["byteSize"] <= 393216
               and max(normalized["width"], normalized["height"]) <= 768
               and normalized["metadataStripped"] is True,
               "Actual normalized image provenance/budget differs")
        observation = result["result"]
        ensure(set(observation) == {"observations", "uncertainties", "limitations"}
               and observation["observations"] and observation["limitations"],
               "Vision result is not a strict bounded observation")
        result_text = json.dumps(observation, ensure_ascii=False)
        ensure("红" in result_text or "red" in result_text.lower(),
               "Actual model did not identify the synthetic red-image cue")
        (output / "observation.json").write_text(result_text)
        after = decoded(editor.call("GET", prefix + "/context"))
        ensure(after["revision"] == revision and len(after["references"]) == 1,
               "Vision result was automatically applied to planning context")
        passed("actual_official_sdk_proxy_image_result_without_automatic_context_write",
               model=result["model"], normalization=normalized)

        viewer.call("GET", request_path)
        policy_path = f"/projects/{project_id}/download-policy"
        policy = decoded(admin.call("GET", policy_path))
        rules = deepcopy(policy["rules"])
        rules["VIEWER"]["REFERENCE"] = False
        denied = decoded(admin.call("PUT", policy_path, json_body={
            "revision": policy["revision"], "rules": rules,
        }))
        viewer.call("GET", request_path, expected=(403,))
        viewer.call("GET", history_path, expected=(403,))
        viewer.call("GET", "/jobs/" + request["taskId"], expected=(403,))
        jobs = decoded(viewer.call("GET", "/jobs?projectId=" + project_id))
        for item in jobs["items"]:
            if item["id"] == request["taskId"]:
                ensure(not any(item.get(key) for key in ("result", "result_json", "resultJson")),
                       "Generic job list leaked denied vision observation")
        jobs_text = json.dumps(jobs, ensure_ascii=False)
        ensure(report["sourceSha256"] not in jobs_text and normalized["sha256"] not in jobs_text,
               "Generic job list leaked the denied vision payload/result provenance")
        asset_tasks = decoded(viewer.call("GET", "/assets/" + asset_id))["tasks"]
        for encoded in (jobs_text, json.dumps(asset_tasks, ensure_ascii=False)):
            ensure(not any(text in encoded for text in observation["observations"]),
                   "A generic task surface leaked the denied vision observation text")
        admin.call("PUT", policy_path, json_body={
            "revision": denied["revision"], "rules": policy["rules"],
        })
        passed("reference_policy_protects_image_results_history_and_generic_job_paths")

        note = "人工核对：这张合成图片为红色；不据此推断几何尺寸或缺失形状。"
        apply_path = request_path + "/apply"
        viewer.call("POST", apply_path, expected=(403,),
                    json_body={"revision": revision, "description": note})
        editor.call("POST", apply_path, expected=(409,),
                    json_body={"revision": revision + 1, "description": note})
        applied = decoded(editor.call("POST", apply_path, json_body={
            "revision": revision, "description": note,
        }))
        reference_id_note = applied["referenceId"]
        applied_context = decoded(editor.call("GET", prefix + "/context"))
        ensure(applied_context["revision"] == revision + 1,
               "Explicit manual apply did not advance context revision exactly once")
        note_record = next(item for item in applied_context["references"]
                           if item["id"] == reference_id_note)
        ensure(note_record["kind"] == "NOTE" and request["id"] in note_record["description"]
               and report["sourceSha256"] in note_record["description"]
               and result["model"] in note_record["description"],
               "Manual note lost source request, model or original-image hash")
        again = decoded(editor.call("POST", apply_path, json_body={
            "revision": revision, "description": note,
        }))
        ensure(again["referenceId"] == reference_id_note
               and decoded(editor.call("GET", prefix + "/context"))["revision"] == revision + 1,
               "Repeated apply duplicated the note or context revision")
        editor.call("POST", apply_path, expected=(409,),
                    json_body={"revision": revision + 1, "description": note + "另一个版本"})
        passed("explicit_human_note_provenance_revision_conflict_and_apply_idempotency")

        editor.call("DELETE", prefix + f"/references/{reference_id}?revision={revision + 1}")
        historical = decoded(editor.call("GET", request_path))
        ensure(historical["result"] == observation and not historical["applicable"],
               "Removing original reference rewrote history or left request applicable")
        history = decoded(editor.call("GET", history_path))
        ensure(history["total"] == 1 and history["items"][0]["id"] == request["id"],
               "Version history lost result after original-image removal")
        editor.call("POST", path, expected=(409,), json_body={
            "revision": revision + 2, "consent": True, "idempotencyKey": uuid.uuid4().hex,
            "expectedProvider": capability["provider"], "expectedModel": capability["model"],
        })
        passed("deleted_source_keeps_immutable_readonly_history_without_new_paid_request")
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["errorType"] = type(error).__name__
        # Local assertion messages contain routes/status only, never credentials.
        if type(error).__name__ in ("Failure", "AssertionError"):
            report["error"] = str(error)
        raise
    finally:
        if admin is not None:
            # These synthetic accounts are disabled rather than deleting history.
            for person in people.values():
                try:
                    admin.call("PATCH", "/users/" + person["username"],
                               json_body={"enabled": False})
                except Exception:
                    report.setdefault("cleanupWarnings", []).append("test_account_disable_failed")
        save()
        for item in clients:
            item.close()
        print(output / "report.json", flush=True)


if __name__ == "__main__":
    main()
