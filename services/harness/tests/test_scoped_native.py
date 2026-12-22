import asyncio
import json
import uuid

import httpx
import pytest

from aifix_harness.scoped_native import ScopedNativePool, import_history, scope_key


def identity(**patch):
    return dict(
        {
            "projectId": "tutorial",
            "username": "reader",
            "assetId": "cup",
            "assetVersionId": "version-1",
            "taskIds": [],
            "admin": False,
            "canWrite": False,
        },
        **patch,
    )


def test_consult_scope_includes_user_asset_version_and_project():
    base = identity()
    for field in ("username", "assetId", "assetVersionId", "projectId"):
        assert scope_key(base, "consult") != scope_key(base | {field: "other"}, "consult")
    assert scope_key(base, "shared") == scope_key(
        base | {"username": "operator", "canWrite": True}, "shared"
    )
    with pytest.raises(PermissionError):
        scope_key(base, "admin")
    with pytest.raises(ValueError):
        scope_key(identity(assetVersionId=None), "consult")


@pytest.mark.parametrize(("context", "question", "expected"), [
    (dict(scanRole="joined", openingCount=7, boundaryEdgeCount=70, faceCount=1157898,
          assetStatus="ARCHIVED", resultEdges=0, patchFaces=70, resultClosed=True),
     "这尊秦俑的右臂怎么修复？", ("网格已闭合", "第二份实扫分件")),
    (dict(scanRole="torso", assetStatus="READY"),
     "我上传这个左手缺损的，跑完流程可以修复成完整的吗？",
     ("画面左侧", "右前臂", "内置参考", "无需再上传", "Agent 识别并补全", "确认并执行")),
])
def test_preset_native_chat_uses_the_real_question_and_only_local_context(
        tmp_path, monkeypatch, context, question, expected):
    monkeypatch.setenv("AIFIX_PRESET_MODE", "true")
    monkeypatch.setenv("AI_PROXY_BASE_URL", "http://127.0.0.1:9")
    monkeypatch.setenv("AI_PROXY_API_KEY", "unused")

    async def check():
        pool = ScopedNativePool(tmp_path)
        who = identity(presetMode=True, assetContext=context)
        try:
            viewer = await pool.get(who, "consult")
            async with httpx.AsyncClient(trust_env=False, timeout=10) as client:
                async def rpc(method, args):
                    response = await client.post(
                        viewer.origin + "/api/" + method,
                        headers=viewer.headers(who, "consult"),
                        json={"type": "client-request", "rpcId": str(uuid.uuid4()),
                              "method": method, "payload": {"args": args}},
                    )
                    result = response.json()["result"]
                    assert result["ok"], result.get("error")
                    return result["value"]

                routes = json.dumps(await rpc("session/modelCatalog", {}))
                assert "reform-preset-v1" in routes and "reform-proxy" not in routes
                sid = (await rpc("session/create", {"request": {}}))["sessionId"]
                await rpc("session/prompt", {"request": {
                    "sessionId": sid, "requestId": str(uuid.uuid4()), "mode": "queue",
                    "content": [{"type": "text", "text": question}],
                }})
                for _ in range(60):
                    completed = any(
                        all(word in text for word in expected)
                        and "使用预置配准" not in text
                        for path in pool.root.glob(f"*/sessions/*/{sid}/session.v*.jsonl")
                        for text in [path.read_text()]
                    )
                    if completed:
                        break
                    await asyncio.sleep(.1)
                assert completed
        finally:
            await pool.close()

    asyncio.run(check())


def history(root, task, project="tutorial"):
    name = f"plan-{task}-first"
    meta = root / "metadata" / (name + ".json")
    meta.parent.mkdir(exist_ok=True)
    meta.write_text(json.dumps(dict(projectId=project, taskId=task, sessionId=name)))
    source = root / "sessions" / "original-workspace" / name / "session.v4.jsonl"
    source.parent.mkdir(parents=True)
    source.write_text(
        json.dumps(
            dict(
                type="session",
                version=4,
                id=name,
                createdAt=123,
                cwd="/original",
                isSeeded=False,
                delegationDepth=0,
            )
        )
        + "\n"
    )
    return source


def test_history_requires_both_project_and_task_matches_and_never_overwrites(tmp_path):
    source = history(tmp_path, "matching")
    history(tmp_path, "foreign", project="foreign")
    history(tmp_path, "unknown-task")
    work = tmp_path / "scoped"
    work.mkdir()
    dst = work / "sessions"
    who = identity(taskIds=["matching", "foreign"])
    import_history(tmp_path, dst, work, who)
    outputs = list(dst.glob("*/*/session.v4.jsonl"))
    assert len(outputs) == 1
    target = outputs[0]
    assert target.parent.name == "plan-matching-first"
    assert (
        json.loads(target.read_text())["cwd"] == str(work)
        and json.loads(source.read_text())["cwd"] == "/original"
    )
    target.write_text("continuation")
    import_history(tmp_path, dst, work, who)
    assert target.read_text() == "continuation"


def test_native_rpc_enforces_membership_and_persists_real_session(tmp_path, monkeypatch):
    monkeypatch.setenv("AIFIX_SETTINGS_DIR", str(tmp_path / "unused"))
    monkeypatch.setenv("HARNESS_PROVIDER", "proxy")
    monkeypatch.setenv("AI_PROXY_BASE_URL", "http://127.0.0.1:9/v1")
    monkeypatch.setenv("AI_PROXY_MODEL", "fixture")
    monkeypatch.setenv("AI_PROXY_API_KEY", "unused")

    async def check():
        class Rpc:
            async def call(self, r, actor, method, args):
                packet = {
                    "type": "client-request",
                    "rpcId": str(uuid.uuid4()),
                    "method": method,
                    "payload": {"args": args},
                }
                resp = await client.post(
                    r.origin + "/api/" + method, json=packet, headers=r.headers(actor, "shared")
                )
                return resp.json()["result"]

        api = Rpc()
        pool = ScopedNativePool(tmp_path)
        operator = identity(username="operator", canWrite=True)
        reader = identity()
        async with httpx.AsyncClient(trust_env=False) as client:
            try:
                shared = await pool.get(operator, "shared")
                assert shared is await pool.get(reader, "shared")
                catalog = await api.call(shared, reader, "session/modelCatalog", {})
                assert catalog["ok"]
                routes = json.dumps(catalog["value"])
                assert "reform-proxy" in routes and "fixture" in routes
                assert "deepseek-official" not in routes
                denied = await api.call(shared, reader, "session/create", {"request": {}})
                assert not denied["ok"]
                added = await api.call(shared, operator, "session/create", {"request": {}})
                sid = added["value"]["sessionId"]
                rows = await api.call(shared, reader, "session/list", {"_request": {}})
                assert sid in [r["sessionId"] for r in rows["value"]["items"]]
                assert not (
                    await api.call(
                        shared,
                        reader,
                        "session/prompt",
                        {
                            "request": {
                                "sessionId": sid,
                                "requestId": "read-test",
                                "mode": "queue",
                                "content": [{"type": "text", "text": "not submitted"}],
                            }
                        },
                    )
                )["ok"]
                assert not (
                    await api.call(
                        shared, operator, "session/create", {"request": {"cwd": "/tmp/other"}}
                    )
                )["ok"]
                history(tmp_path, "later")
                shared.last_import = 0
                same = await pool.get(operator | {"taskIds": ["later"]}, "shared")
                assert same is shared
                for _ in range(25):
                    listed = await api.call(shared, reader, "session/list", {"_request": {}})
                    if any(
                        row["sessionId"] == "plan-later-first" for row in listed["value"]["items"]
                    ):
                        break
                    await asyncio.sleep(0.2)
                else:
                    raise AssertionError("New history never became visible in the running project")
            finally:
                await pool.close()

    asyncio.run(check())
