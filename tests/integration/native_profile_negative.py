#!/usr/bin/env python3
"""Exercise the actual official native readonly principal in an isolated process."""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
import socket
import sys
import tempfile
import uuid

import httpx

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services/harness/src"))
from aifix_harness.native import NativeConsole  # noqa: E402


async def scenario(report):
    with socket.socket() as reservation:
        reservation.bind(("127.0.0.1", 0))
        port = reservation.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix="independent-native-audit-") as directory:
        previous = os.environ.get("HARNESS_TRACE_ROOT")
        os.environ["HARNESS_TRACE_ROOT"] = directory
        native = NativeConsole(port)
        try:
            await native.start()
            async with httpx.AsyncClient(trust_env=False, timeout=10) as http:
                anonymous = await http.get(native.origin + "/")
                assert anonymous.status_code == 401, "Anonymous native access admitted"
                headers = native.headers()
                page = await http.get(native.origin + "/", headers=headers)
                assert page.status_code == 200 and '"owner":false' in page.text
                assert native.secret not in page.text, "Internal authentication leaked into HTML"
                report["checks"].append({"name": "actual_native_nonowner_boot", "status": "PASS"})

                async def rpc(method, args, allow_missing=False):
                    response = await http.post(native.origin + "/api/" + method, headers=headers,
                                               json={"type": "client-request", "rpcId": uuid.uuid4().hex,
                                                     "method": method, "payload": {"args": args}})
                    if allow_missing and response.status_code == 404:
                        return {"ok": False, "error": {"code": "native/route-not-found"}}
                    assert response.status_code == 200, f"RPC transport unexpectedly failed: {method}: {response.status_code}"
                    return response.json()["result"]

                listing = await rpc("session/list", {"_request": {}})
                assert listing == {"ok": True, "value": {"items": []}}, "Read-only list unavailable"
                settings = await rpc("settings/describe", {})
                assert settings.get("ok") is True, "Restricted native settings description unavailable"
                assert isinstance(settings.get("value", {}).get("namespaces"), list), "Unexpected settings description shape"
                assert native.secret not in json.dumps(settings), "Settings description exposed internal authentication"
                report["checks"].append({"name": "settings/describe_readonly_metadata", "status": "PASS"})
                # A brand-valid but unbound ID avoids claiming or interfering with any real session.
                phantom = "independent-unbound-session"
                operations = {
                    "session/prompt": {"request": {"requestId": uuid.uuid4().hex, "sessionId": phantom,
                                                   "mode": "queue", "content": []}},
                    "session/cancel": {"request": {"sessionId": phantom}},
                    "session/create": {"request": {}},
                    "workspace/create": {"request": {"path": directory}},
                    "workspace/delete": {"request": {"workspaceId": "independent-unbound-workspace"}},
                    "settings/update": {"ns": "web-runtime", "patch": {"openBrowser": False}},
                    "settings/replace": {"ns": "web-runtime", "section": {}},
                    "settings/mutate": {"ns": "web-runtime", "ops": []},
                    "settings/openSettingsDocument": {},
                }
                for method, args in operations.items():
                    result = await rpc(method, args)
                    assert result.get("ok") is False, "Mutating RPC admitted"
                    code = result.get("error", {}).get("code")
                    assert code == "remote-access/denied", "Mutation was not rejected by native authorization"
                    report["checks"].append({"name": method, "status": "PASS", "refusalCode": code})
                # These are actual official remote endpoints. An inactive service is a safe
                # refusal; argument/schema errors are deliberately not accepted as proof.
                disabled = {
                    "terminal/list": {},
                    "credentials/describe": {"refs": ["AI_PROXY_API_KEY"]},
                    "pluginManager/install": {"request": {}},
                    "workspaceFiles/read": {"workspaceFileScope": phantom,
                                            "path": "/definitely-not-a-real-private-file", "range": {}},
                }
                inactive = {"remote-access/denied", "gateway/definition-unavailable",
                            "gateway/method-unavailable", "gateway/service-unavailable",
                            "gateway/lookup-unavailable", "gateway/invocation-unavailable",
                            "native/route-not-found"}
                for method, args in disabled.items():
                    result = await rpc(method, args, allow_missing=True)
                    assert result.get("ok") is False, "Disabled native capability admitted"
                    code = result.get("error", {}).get("code")
                    assert code in inactive, f"Capability refusal is inconclusive: {method}: {code}"
                    report["checks"].append({"name": method, "status": "PASS", "refusalCode": code})
                assert not any((Path(directory) / "sessions").rglob("session.v3.jsonl")), "Audit created an Agent session"
        finally:
            await native.stop()
            if previous is None:
                os.environ.pop("HARNESS_TRACE_ROOT", None)
            else:
                os.environ["HARNESS_TRACE_ROOT"] = previous


def main():
    run_id = uuid.uuid4().hex[:10]
    output = ROOT / ".run/native-profile-negative" / run_id
    output.mkdir(parents=True, exist_ok=True)
    report = {"runId": run_id, "source": "INDEPENDENT_ISOLATED_OFFICIAL_NATIVE",
              "modelCallsMade": False, "taskClaimsMade": False, "checks": [], "status": "RUNNING"}
    try:
        asyncio.run(scenario(report))
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["failureCategory"] = type(error).__name__
        # Assertions contain only hardcoded method names/refusal codes, no raw bodies.
        if isinstance(error, AssertionError):
            report["failureCheck"] = str(error)
    (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(report["status"] + " " + str(output.relative_to(ROOT) / "report.json"))
    return 0 if report["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
