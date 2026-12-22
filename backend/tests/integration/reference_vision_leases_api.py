#!/usr/bin/env python3
"""Independent real V8 lease/cancellation checks with no model execution.

The coordinator must pause the automatic Harness and reserve the VISION queue
before running. This script never imports/calls the SDK, fabricates a successful
observation, writes SQL, stops a service or changes another project's data.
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

import httpx

from context_api import wait_analysis
from negative_api import Client, Failure, decoded, ensure
from reference_vision_api import red_png

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from dev import environment  # noqa: E402


def jpeg_size(raw):
    """Independent JPEG SOF check, not the Harness implementation under test."""
    ensure(raw[:2] == b"\xff\xd8" and raw[-2:] == b"\xff\xd9", "Not a complete JPEG")
    offset = 2
    while offset + 4 <= len(raw):
        ensure(raw[offset] == 255, "Invalid JPEG marker prefix")
        while offset < len(raw) and raw[offset] == 255:
            offset += 1
        ensure(offset + 3 <= len(raw), "Truncated JPEG header")
        marker = raw[offset]
        offset += 1
        length = struct.unpack_from(">H", raw, offset)[0]
        ensure(length >= 2 and offset + length <= len(raw), "Invalid JPEG segment size")
        if marker in (0xc0, 0xc1, 0xc2):
            ensure(length >= 8, "Invalid JPEG frame")
            height, width = struct.unpack_from(">HH", raw, offset + 3)
            return width, height
        offset += length
    raise Failure("No JPEG frame found")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--harness-paused", action="store_true",
                        help="Coordinator verified the automatic Harness process has stopped.")
    parser.add_argument("--exclusive-vision-queue", action="store_true",
                        help="Coordinator reserved the VISION queue for isolated no-model tests.")
    args = parser.parse_args()
    if not args.harness_paused or not args.exclusive_vision_queue:
        parser.error("Both pause and exclusive queue confirmations are required before any writes")
    config = environment()
    origin = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/")
    base = origin + "/api/v1"
    run_id = uuid.uuid4().hex[:10]
    output = ROOT / ".run/reference-vision-leases" / run_id
    output.mkdir(parents=True)
    clients, owned, people = [], {}, {}
    report = {
        "runId": run_id, "source": "INDEPENDENT_REAL_REFERENCE_VISION_LEASE_API",
        "operatorConfirmedHarnessPaused": True, "operatorReservedVisionQueue": True,
        "modelCallsMade": False, "sdkImportedOrExecuted": False,
        "successfulModelResultsFabricated": False, "successfulResultPublications": 0,
        "databaseWritesThroughApiOnly": True, "syntheticImage": True,
        "status": "RUNNING", "checks": [],
        "notTested": ["provider_billing_after_cancel", "real_customer_image_accuracy",
                      "automatic_runner_process_cancellation", "server_crash_injection"],
    }
    admin = editor = None
    asset_id = version_id = project_id = ""
    original_policy = None
    internal = httpx.Client(timeout=15, trust_env=False)
    harness_headers = {"Authorization": "Bearer " + config["HARNESS_TOKEN"]}
    worker_headers = {"Authorization": "Bearer " + config["WORKER_TOKEN"]}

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

    def request(method, path, expected=(200,), *, headers=None, json_body=None):
        response = internal.request(method, origin + path, headers=headers, json=json_body)
        ensure(response.status_code in expected,
               f"{method} {path}: HTTP {response.status_code}, expected {expected}")
        return response

    def no_foreign_queue():
        # Claim API has no project filter. Refuse to touch the shared queue if
        # another project's queued VISION task appears in the reserved window.
        queued = decoded(admin.call("GET", "/jobs?status=QUEUED&q=REFERENCE_VISION&size=100"))
        ensure(queued["total"] == len(queued["items"]), "VISION queue exceeds bounded audit page")
        ensure(all(row["id"] in owned for row in queued["items"]),
               "Another project's VISION task is queued; stop before claiming")
        return queued["items"]

    def create_request(reference, revision, capability):
        no_foreign_queue()
        path = (f"/assets/{asset_id}/versions/{version_id}/references/"
                f"{reference}/vision-requests")
        body = {"revision": revision, "consent": True, "idempotencyKey": uuid.uuid4().hex,
                "expectedProvider": capability["provider"], "expectedModel": capability["model"]}
        created = decoded(editor.call("POST", path, expected=(201,), json_body=body))
        owned[created["taskId"]] = {"request": created, "path": path, "body": body}
        report["requestIds"] = [item["request"]["id"] for item in owned.values()]
        report["taskIds"] = list(owned)
        save()
        return created

    def claim_own(created):
        no_foreign_queue()
        response = request("POST", "/internal/harness/tasks/claim", headers=harness_headers,
                           json_body={"workerId": "lease-audit-" + run_id,
                                      "capabilities": ["REFERENCE_VISION"]})
        claim = decoded(response)
        ensure(claim["id"] == created["taskId"] and claim["id"] in owned,
               "Reserved queue did not return this isolated task; no result will be published")
        ensure(claim["type"] == "REFERENCE_VISION" and claim["attempt"] == 1,
               "VISION task type or single-attempt contract differs")
        owned[claim["id"]]["claim"] = claim
        return claim

    def task_state(task):
        return decoded(admin.call("GET", "/jobs/" + task))

    def wait_terminal(task, expected, timeout=65):
        started, deadline = time.monotonic(), time.monotonic() + timeout
        while time.monotonic() < deadline:
            value = task_state(task)
            if value["status"] in ("COMPLETED", "FAILED", "CANCELLED"):
                ensure(value["status"] == expected, "Unexpected terminal VISION task state")
                return value, time.monotonic() - started
            time.sleep(1)
        raise Failure("Real lease recovery did not reach the expected terminal state")

    def lease_path(claim, suffix):
        return f"/internal/harness/tasks/{claim['id']}/{suffix}"

    def image(claim, expected=(200,), token=None, headers=None):
        return request("GET", lease_path(claim, "vision-image"), expected,
                       headers=(headers if headers is not None else harness_headers) | {
                           "X-Task-Lease": claim["leaseToken"] if token is None else token})

    def heartbeat(claim, expected=(200,), token=None):
        return request("POST", lease_path(claim, "heartbeat"), expected, headers=harness_headers,
                       json_body={"leaseToken": claim["leaseToken"] if token is None else token})

    def invalid_complete(claim):
        # Deliberately invalid publication on an invalidated lease. No valid
        # observation/result is ever synthesized or accepted in this test.
        # Deleted source deliberately stays hidden (404) before lease rejection;
        # either denial is valid, and neither can publish an observation.
        request("POST", lease_path(claim, "complete"), (404, 409), headers=harness_headers,
                json_body={"leaseToken": claim["leaseToken"], "result": {}})

    def replay_terminal(created, expected):
        item = owned[created["taskId"]]
        again = decoded(editor.call("POST", item["path"], expected=(201,), json_body=item["body"]))
        ensure(again["id"] == created["id"] and again["taskId"] == created["taskId"]
               and again["status"] == expected, "Terminal idempotency replay revived a paid task")
        ensure(not no_foreign_queue(), "Terminal replay unexpectedly queued another VISION task")

    def fail_own_preflight(claim, code):
        # A real negative-test preflight failed; explicitly close only our own
        # lease through the normal failure callback, without publishing a result.
        request("POST", lease_path(claim, "fail"), headers=harness_headers,
                json_body={"leaseToken": claim["leaseToken"], "errorCode": code})
        ensure(task_state(claim["id"])["status"] == "FAILED",
               "Own failed preflight did not become FAILED")

    try:
        admin = client()
        admin.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        no_foreign_queue()
        for state in ("RUNNING", "CANCEL_REQUESTED"):
            existing = decoded(admin.call(
                "GET", f"/jobs?status={state}&q=REFERENCE_VISION&size=100"))
            ensure(existing["total"] == 0, "An existing VISION task is active; reserve a clean window")
        capability = decoded(admin.call("GET", "/system/resources"))["referenceVision"]
        ensure(capability["available"] and capability["proxyImageSupported"],
               "Verified optional VISION capability is not enabled")
        project = decoded(admin.call("POST", "/projects", expected=(201,), json_body={
            "name": "视觉租约取消独立验收 " + run_id,
            "description": "合成图与盖板，暂停模型Runner后仅测真实租约/权限/取消，不调用模型。",
        }))
        project_id = project["id"]
        report["projectId"] = project_id
        username = "vlease_" + run_id + "_editor"
        password = "L9!" + secrets.token_urlsafe(20)
        admin.call("POST", "/users", expected=(201,), json_body={
            "username": username, "displayName": "视觉租约独立验收", "password": password,
            "role": "MEMBER",
        })
        editor = client()
        editor.login(username, password)
        people[username] = editor
        admin.call("PUT", f"/projects/{project_id}/members/{username}",
                   json_body={"role": "EDITOR"})
        raw = (ROOT / "backend/tests/fixtures/models/storage-lid-damaged.obj").read_bytes()
        created = decoded(editor.call("POST", "/assets", expected=(201,), data={
            "projectId": project_id, "name": "无模型租约验收盖板", "units": "mm", "upAxis": "Z",
        }, files={"file": ("lease-lid.obj", raw, "application/octet-stream")}))
        asset_id = created["id"]
        asset, version = wait_analysis(editor, asset_id)
        version_id = version["id"]
        report.update(assetId=asset_id, versionId=version_id)
        prefix = f"/assets/{asset_id}/versions/{version_id}"
        png = red_png()
        context = decoded(editor.call("POST", prefix + "/references", data={
            "revision": "0", "title": "租约测试合成红图", "description": "不会调用任何模型",
        }, files={"file": ("synthetic-lease-red.png", png, "image/png")}))
        reference = next(item for item in context["references"] if item["kind"] == "IMAGE")
        reference_id, revision = reference["id"], context["revision"]
        source_hash = hashlib.sha256(png).hexdigest()
        report["sourceSha256"] = source_hash
        passed("isolated_actual_mesh_analysis_and_synthetic_reference_created")

        hello = {"workerId": "lease-audit-" + run_id, "capabilities": ["REFERENCE_VISION"]}
        request("POST", "/internal/worker/tasks/claim", (204,),
                headers=worker_headers, json_body=hello)
        request("POST", "/internal/harness/tasks/claim", (401,),
                headers=worker_headers, json_body=hello)
        request("POST", "/internal/worker/tasks/claim", (401,),
                headers=harness_headers, json_body=hello)
        request("POST", "/internal/harness/tasks/claim", (401,), json_body=hello)
        request("POST", "/internal/harness/tasks/claim", (401,),
                headers={"Authorization": "Bearer invalid-test-token"}, json_body=hello)
        passed("cpu_cannot_claim_vision_and_internal_tokens_are_separate")

        first = create_request(reference_id, revision, capability)
        claim = claim_own(first)
        image(claim, (409,), token="invalid-lease")
        heartbeat(claim, (409,), token="invalid-lease")
        image(claim, (401,), headers=worker_headers)
        image(claim, (401,), headers={})
        request("GET", f"/internal/worker/tasks/{claim['id']}/input", (409,),
                headers=worker_headers | {"X-Task-Lease": claim["leaseToken"]})
        request("POST", f"/internal/worker/tasks/{claim['id']}/complete", (409,),
                headers=worker_headers,
                json_body={"leaseToken": claim["leaseToken"], "result": {}})
        normalized = image(claim)
        derived = normalized.content
        width, height = jpeg_size(derived)
        ensure(normalized.headers.get("content-type", "").startswith("image/jpeg")
               and 0 < len(derived) <= 393216 and max(width, height) <= 768,
               "Leased normalized JPEG exceeded its actual budget")
        ensure(normalized.headers["x-source-sha256"] == source_hash
               and normalized.headers["x-image-sha256"] == hashlib.sha256(derived).hexdigest()
               and int(normalized.headers["x-image-width"]) == width
               and int(normalized.headers["x-image-height"]) == height,
               "Leased image bytes and source/normalized provenance differ")
        ensure("no-store" in normalized.headers.get("cache-control", ""),
               "Leased image response is cacheable")
        heartbeat(claim)
        passed("only_valid_lease_fetches_verified_bounded_uncached_normalized_jpeg",
               normalizedSha256=hashlib.sha256(derived).hexdigest(),
               normalizedBytes=len(derived), dimensions=[width, height])

        policy_path = f"/projects/{project_id}/download-policy"
        original_policy = decoded(admin.call("GET", policy_path))
        denied_rules = deepcopy(original_policy["rules"])
        denied_rules["EDITOR"]["REFERENCE"] = False
        policy = decoded(admin.call("PUT", policy_path, json_body={
            "revision": original_policy["revision"], "rules": denied_rules,
        }))
        image(claim, (403,))
        heartbeat(claim, (403,))
        editor.call("GET", "/assets/" + asset_id)  # Editing membership still exists.
        editor.call("POST", "/jobs/" + claim["id"] + "/cancel", expected=(204,))
        ensure(task_state(claim["id"])["status"] == "CANCEL_REQUESTED",
               "Editor without REFERENCE could not request cancellation")
        admin.call("PUT", policy_path, json_body={
            "revision": policy["revision"], "rules": original_policy["rules"],
        })
        passed("creator_reference_revocation_blocks_image_and_heartbeat_but_edit_can_cancel")
        image(claim, (409,))
        heartbeat(claim, (409,))
        invalid_complete(claim)
        terminal, elapsed = wait_terminal(claim["id"], "CANCELLED")
        ensure(terminal["attempt"] == 1 and terminal.get("result") is None,
               "Cancelled task has a fabricated result or another attempt")
        replay_terminal(first, "CANCELLED")
        passed("cancelled_old_lease_cannot_read_renew_or_publish_and_terminal_replay_stays_terminal",
               realRecoverySeconds=elapsed)

        expiring = create_request(reference_id, revision, capability)
        expired_claim = claim_own(expiring)
        terminal, elapsed = wait_terminal(expired_claim["id"], "FAILED")
        ensure(terminal["attempt"] == 1 and terminal.get("errorCode") == "LEASE_EXPIRED",
               "Expired VISION task was retried or lost its terminal reason")
        image(expired_claim, (409,))
        heartbeat(expired_claim, (409,))
        invalid_complete(expired_claim)
        replay_terminal(expiring, "FAILED")
        request("POST", "/internal/harness/tasks/claim", (204,),
                headers=harness_headers, json_body=hello)
        passed("real_expired_vision_lease_fails_once_and_never_requeues_or_revives",
               realRecoverySeconds=elapsed)

        changing = create_request(reference_id, revision, capability)
        changing_claim = claim_own(changing)
        changed = editor.call("POST", prefix + "/references", expected=(200, 409), json_body={
            "revision": revision, "kind": "NOTE", "title": "人工上下文修订",
            "description": "仅验证进行中图像任务的上下文失效门禁，不是AI识图结果。", "dimensions": [],
        })
        if changed.status_code == 200:
            context = decoded(changed)
            ensure(context["revision"] == revision + 1, "Context write did not advance revision")
            revision = context["revision"]
            image(changing_claim, (409,))
            heartbeat(changing_claim, (409,))
            behavior = "WRITE_ALLOWED_THEN_STALE_LEASE_IMAGE_AND_HEARTBEAT_REJECTED"
        else:
            image(changing_claim)
            behavior = "ACTIVE_TASK_WRITE_GUARD_REJECTED_CONTEXT_CHANGE"
        fail_own_preflight(changing_claim, "VISION_CONTEXT_PREFLIGHT_CLOSED")
        invalid_complete(changing_claim)
        passed("context_mutation_safety_recorded_from_actual_write_behavior", behavior=behavior)

        removing = create_request(reference_id, revision, capability)
        removed_claim = claim_own(removing)
        removed = editor.call("DELETE", prefix + f"/references/{reference_id}?revision={revision}",
                              expected=(200, 409))
        if removed.status_code == 200:
            context = decoded(removed)
            ensure(context["revision"] == revision + 1, "Reference delete did not advance revision")
            revision = context["revision"]
            image(removed_claim, (404, 409))
            heartbeat(removed_claim, (404, 409))
            behavior = "REMOVAL_ALLOWED_THEN_LEASE_SOURCE_REJECTED"
        else:
            image(removed_claim)
            behavior = "ACTIVE_TASK_WRITE_GUARD_REJECTED_REFERENCE_REMOVAL"
        fail_own_preflight(removed_claim, "VISION_SOURCE_PREFLIGHT_CLOSED")
        invalid_complete(removed_claim)
        replay_terminal(removing, "FAILED")
        if removed.status_code == 200:
            editor.call("POST", owned[removing["taskId"]]["path"], expected=(409,), json_body={
                "revision": revision, "consent": True, "idempotencyKey": uuid.uuid4().hex,
                "expectedProvider": capability["provider"], "expectedModel": capability["model"],
            })
        passed("source_removal_safety_and_old_terminal_idempotency_are_preserved", behavior=behavior)
        final = decoded(editor.call("GET", "/assets/" + asset_id))
        ensure(final["currentVersionId"] == version_id
               and not any(item["kind"] == "CANDIDATE" for item in final["versions"]),
               "No-model lease tests unexpectedly created a repair candidate/version")
        ensure(all(task_state(task)["status"] in ("FAILED", "CANCELLED") for task in owned),
               "An owned negative-test task remained active")
        passed("no_successful_observation_or_repair_was_fabricated_and_all_owned_tasks_terminal")
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["errorType"] = type(error).__name__
        if isinstance(error, (Failure, AssertionError)):
            report["error"] = str(error)
        return_code = 1
    else:
        return_code = 0
    finally:
        if admin is not None:
            if project_id and original_policy is not None:
                try:
                    current = decoded(admin.call("GET", f"/projects/{project_id}/download-policy"))
                    if current["rules"] != original_policy["rules"]:
                        admin.call("PUT", f"/projects/{project_id}/download-policy", json_body={
                            "revision": current["revision"], "rules": original_policy["rules"],
                        })
                except Exception:
                    report.setdefault("cleanupWarnings", []).append("own_policy_restore_failed")
            # Only our isolated asset's tasks can be cancelled; no global queue
            # cleanup or mutation of another user's task is ever attempted.
            if asset_id:
                try:
                    tasks = decoded(admin.call("GET", "/assets/" + asset_id))["tasks"]
                    for task in tasks:
                        if task["status"] in ("QUEUED", "RUNNING"):
                            admin.call("POST", "/jobs/" + task["id"] + "/cancel", expected=(204,))
                except Exception:
                    report.setdefault("cleanupWarnings", []).append("own_task_cleanup_failed")
            for username in people:
                try:
                    admin.call("PATCH", "/users/" + username, json_body={"enabled": False})
                except Exception:
                    report.setdefault("cleanupWarnings", []).append("test_account_disable_failed")
        report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        save()
        internal.close()
        for account in clients:
            account.close()
        print(output / "report.json", flush=True)
    return return_code


if __name__ == "__main__":
    raise SystemExit(main())
