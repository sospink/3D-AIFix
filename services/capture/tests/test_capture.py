from __future__ import annotations

import hashlib
import os
import stat

import pytest

from aifix_capture.client import CHUNK_BYTES, endpoint
from aifix_capture.cli import main
from aifix_capture.errors import ConfigurationError, FileChanged, RetryLater, StopSync, UnsafeFile
from aifix_capture.files import candidates, open_safe, root_directory, snapshot, stable_files
from aifix_capture.state import State
from aifix_capture.sync import Sync, validate_session


def hash_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


@pytest.mark.parametrize(("raw", "expected"), [
    ("http://LOCALHOST:8080", "http://localhost:8080/api/v1"),
    ("http://127.0.0.1:8080/api/v1/", "http://127.0.0.1:8080/api/v1"),
    ("http://[::1]:8080", "http://[::1]:8080/api/v1"),
    ("https://example.org/api/v1", "https://example.org/api/v1"),
])
def test_endpoint_normalization(raw, expected):
    assert endpoint(raw) == expected


@pytest.mark.parametrize("raw", [
    "http://example.org", "http://192.168.1.4:8080", "https://alice:secret@example.org",
    "https://example.org/?key=secret", "https://example.org/#token", "file:///tmp/data",
    "https://example.org/other", "http://127.0.0.1:bad", "",
])
def test_unsafe_endpoints_are_rejected_before_credentials(raw):
    with pytest.raises(ConfigurationError):
        endpoint(raw)


def test_scan_ignores_symlinks_hidden_temporary_and_unsupported_files(tmp_path):
    root = tmp_path / "export"
    root.mkdir()
    for name in ("lid.obj", ".private.obj", "scan.obj.part", "scan.tmp", "notes.txt"):
        (root / name).write_bytes(b"model")
    (root / "nested").mkdir()
    (root / "nested" / "mesh.ply").write_bytes(b"model")
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "secret.obj").write_bytes(b"private")
    (root / "shortcut").symlink_to(outside, target_is_directory=True)
    (root / "link.obj").symlink_to(outside / "secret.obj")
    assert candidates(root) == ["lid.obj"]
    assert candidates(root, recursive=True) == ["lid.obj", "nested/mesh.ply"]
    for path in ("../outside/secret.obj", "shortcut/secret.obj", "link.obj"):
        with pytest.raises(UnsafeFile):
            with open_safe(root, path):
                pytest.fail("symlink/escape opened")
    with pytest.raises(ConfigurationError):
        root_directory(root / "shortcut")


def test_two_hashes_detect_same_size_and_mtime_rewrite(tmp_path):
    file = tmp_path / "lid.obj"
    file.write_bytes(b"aaaa")
    previous = file.stat()

    def overwrite(_seconds):
        file.write_bytes(b"bbbb")
        os.utime(file, ns=(previous.st_atime_ns, previous.st_mtime_ns))

    stable, waiting, rejected = stable_files(tmp_path, sleep=overwrite)
    assert not stable and waiting == ["lid.obj"] and not rejected
    stable, waiting, rejected = stable_files(tmp_path, sleep=lambda _: None)
    assert len(stable) == 1 and stable[0].sha256 == hash_bytes(b"bbbb")
    assert not waiting and not rejected


def test_empty_export_waits_oversize_is_explained_and_safe_files_continue(tmp_path):
    (tmp_path / "empty.ply").write_bytes(b"")
    (tmp_path / "okay.obj").write_bytes(b"valid")
    with (tmp_path / "large.stl").open("wb") as stream:
        stream.truncate(100 * 1024 * 1024 + 1)
    stable, waiting, rejected = stable_files(tmp_path, sleep=lambda _: None)
    assert [item.relative for item in stable] == ["okay.obj"]
    assert waiting == ["empty.ply"]
    assert rejected[0][0] == "large.stl" and "100MiB" in rejected[0][1]


def test_private_state_account_project_endpoint_and_root_isolation_and_lock(tmp_path):
    directory = tmp_path / "state"
    root = tmp_path / "root"
    metadata = {"sizeBytes": 1, "sha256": "a" * 64, "units": "mm", "upAxis": "Y"}
    with State(directory) as state:
        namespace = State.namespace("http://localhost/api/v1", "alice", "p", root)
        row = state.create(namespace, "a.obj", metadata)
        assert state.latest(namespace, "a.obj", metadata)["id"] == row["id"]
        for changed in [
            State.namespace("http://127.0.0.1/api/v1", "alice", "p", root),
            State.namespace("http://localhost/api/v1", "bob", "p", root),
            State.namespace("http://localhost/api/v1", "alice", "q", root),
            State.namespace("http://localhost/api/v1", "alice", "p", root / "other"),
        ]:
            assert not state.latest(changed, "a.obj", metadata)
        assert stat.S_IMODE(directory.stat().st_mode) == 0o700
        assert set(state.permissions().values()) == {0o600}
        with pytest.raises(ConfigurationError):
            State(directory)
        assert "password" not in (directory / "capture.sqlite3").read_bytes().decode(
            "latin-1").lower()


def test_state_rejects_existing_database_symlink(tmp_path):
    directory = tmp_path / "state"
    directory.mkdir()
    outside = tmp_path / "outside"
    outside.write_text("preserve")
    (directory / "capture.sqlite3").symlink_to(outside)
    with pytest.raises(ConfigurationError):
        State(directory)
    assert outside.read_text() == "preserve"


def test_dry_run_never_authenticates_or_creates_local_ledger(tmp_path, monkeypatch, capsys):
    source = tmp_path / "source"
    source.mkdir()
    (source / "lid.obj").write_bytes(b"v 0 0 0\n")
    state = tmp_path / "not-created"

    def forbidden(*_args, **_kwargs):
        pytest.fail("dry run authenticated")
    monkeypatch.setattr("aifix_capture.cli.Api", forbidden)
    result = main(["--dry-run", "--directory", str(source), "--state-dir", str(state),
                   "--stable-seconds", "0.1"])
    assert result == 0
    assert not state.exists()
    assert "STABLE_FILE" in capsys.readouterr().out


def test_noninteractive_password_input_never_falls_back_to_plaintext(tmp_path, monkeypatch, capsys):
    monkeypatch.delenv("AIFIX_CAPTURE_PASSWORD", raising=False)
    monkeypatch.setattr("sys.stdin.isatty", lambda: False)

    def forbidden(*_args, **_kwargs):
        pytest.fail("unsafe plaintext prompt or authentication")
    monkeypatch.setattr("aifix_capture.cli.Api", forbidden)
    monkeypatch.setattr("getpass.getpass", forbidden)
    assert main(["--once", "--directory", str(tmp_path), "--project", "p",
                 "--username", "alice"]) == 2
    assert "掩码输入" in capsys.readouterr().out


class FakeApi:
    base = "http://127.0.0.1:8080/api/v1"
    username = "alice"

    def __init__(self):
        self.sessions = {}
        self.keys = {}
        self.calls = []
        self.assets = 0
        self.fail_after_complete = False

    def create(self, metadata, key):
        self.calls.append(("create", key))
        if key in self.keys:
            return dict(self.sessions[self.keys[key]])
        session_id = f"s{len(self.sessions) + 1}"
        session = metadata | {"id": session_id, "status": "OPEN",
                              "chunkSizeBytes": CHUNK_BYTES,
                              "chunkCount": (metadata["sizeBytes"] + CHUNK_BYTES - 1) // CHUNK_BYTES,
                              "uploadedChunks": [], "uploadedBytes": 0}
        self.sessions[session_id] = session
        self.keys[key] = session_id
        return dict(session)

    def get(self, session_id):
        self.calls.append(("get", session_id))
        return dict(self.sessions[session_id])

    def chunk(self, session_id, index, data, sha):
        self.calls.append(("chunk", index))
        assert hash_bytes(data) == sha
        session = self.sessions[session_id]
        chunks = [chunk for chunk in session["uploadedChunks"] if chunk["index"] != index]
        chunks.append({"index": index, "sizeBytes": len(data), "sha256": sha})
        session["uploadedChunks"] = chunks
        session["uploadedBytes"] = sum(chunk["sizeBytes"] for chunk in chunks)
        return dict(session)

    def complete(self, session_id):
        from aifix_capture.errors import RetryLater
        self.calls.append(("complete", session_id))
        session = self.sessions[session_id]
        if session["status"] != "COMPLETED":
            self.assets += 1
            session["status"] = "COMPLETED"
            session["assetId"] = f"a{self.assets}"
        if self.fail_after_complete:
            self.fail_after_complete = False
            raise RetryLater("response lost")
        return {"id": session["assetId"]}


def runner(api, state, root, events, **kwargs):
    return Sync(api, state, root, "p", units="mm", up_axis="Y", emit=events.append,
                stable_seconds=0.1, sleep=lambda _: None, **kwargs)


def test_lost_complete_response_gets_existing_session_and_never_duplicate_asset(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    (source / "lid.obj").write_bytes(b"mesh")
    api = FakeApi()
    api.fail_after_complete = True
    events = []
    with State(tmp_path / "state") as state:
        sync = runner(api, state, source, events)
        assert sync.run_once()["completed"] == 1
        assert api.assets == 1
        assert [kind for kind, _ in api.calls] == ["create", "chunk", "complete", "get", "complete"]
        assert sync.run_once()["unchanged"] == 1
        assert api.assets == 1


def test_resume_process_only_sends_missing_chunks_and_checks_existing_hash(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    content = b"x" * CHUNK_BYTES + b"tail"
    (source / "lid.obj").write_bytes(content)
    api, events = FakeApi(), []
    directory = tmp_path / "state"
    with State(directory) as state:
        sync = runner(api, state, source, events)
        file = snapshot(source, "lid.obj")
        metadata = sync.metadata(file)
        row = state.create(sync.namespace, file.relative, metadata)
        session = api.create(metadata, row["idempotency_key"])
        api.chunk(session["id"], 0, content[:CHUNK_BYTES], hash_bytes(content[:CHUNK_BYTES]))
        state.update(row, state="PAUSED", session_id=session["id"])
    api.calls.clear()
    with State(directory) as state:
        sync = runner(api, state, source, events)
        assert sync.run_once()["completed"] == 1
    assert [call for call in api.calls if call[0] == "chunk"] == [("chunk", 1)]
    assert not any(call[0] == "create" for call in api.calls)
    assert api.assets == 1


def test_cancelled_session_requires_explicit_new_session_flag(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    (source / "lid.obj").write_bytes(b"mesh")
    api, events = FakeApi(), []
    with State(tmp_path / "state") as state:
        sync = runner(api, state, source, events)
        file = snapshot(source, "lid.obj")
        metadata = sync.metadata(file)
        row = state.create(sync.namespace, file.relative, metadata)
        session = api.create(metadata, row["idempotency_key"])
        session["status"] = "EXPIRED"
        api.sessions[session["id"]]["status"] = "EXPIRED"
        state.update(row, state="PAUSED", session_id=session["id"])
        with pytest.raises(StopSync, match="--new-session"):
            sync.run_once()
        assert len(api.sessions) == 1
        explicit = runner(api, state, source, events, new_session=True)
        assert explicit.run_once()["completed"] == 1
        assert len(api.sessions) == 2 and api.assets == 1


def test_file_changed_after_scan_is_never_created_or_completed(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    (source / "lid.obj").write_bytes(b"mesh")
    file = snapshot(source, "lid.obj")
    (source / "lid.obj").write_bytes(b"other")
    api = FakeApi()
    with State(tmp_path / "state") as state:
        with pytest.raises(FileChanged):
            runner(api, state, source, []).sync_file(file)
    assert api.calls == [] and api.assets == 0


def test_duplicate_server_chunk_list_is_rejected():
    metadata = {"projectId": "p", "name": "x", "filename": "x.obj", "sizeBytes": 1,
                "sha256": hash_bytes(b"x"), "units": "mm", "upAxis": "Y"}
    api = FakeApi()
    session = api.create(metadata, "key")
    chunk = {"index": 0, "sizeBytes": 1, "sha256": hash_bytes(b"x")}
    session["uploadedChunks"] = [chunk, chunk]
    session["uploadedBytes"] = 2
    with pytest.raises(StopSync):
        validate_session(session, metadata)


def test_transient_failure_has_finite_retries_and_preserves_original_key(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    (source / "lid.obj").write_bytes(b"mesh")

    class Offline(FakeApi):
        def create(self, metadata, key):
            super().create(metadata, key)
            raise RetryLater("offline")
    api = Offline()
    with State(tmp_path / "state") as state:
        sync = runner(api, state, source, [])
        with pytest.raises(RetryLater):
            sync.run_once()
        assert len(api.calls) == 3
        assert len({key for _, key in api.calls}) == 1
        row = state.list(sync.namespace)[0]
        assert row["state"] == "PAUSED" and row["mtime_ns"] > 0
    assert api.assets == 0


def test_changed_file_during_confirmed_chunk_never_reaches_complete(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    (source / "lid.obj").write_bytes(b"mesh")

    class Writer(FakeApi):
        def chunk(self, *args):
            response = super().chunk(*args)
            (source / "lid.obj").write_bytes(b"changed export")
            return response
    api = Writer()
    with State(tmp_path / "state") as state:
        assert runner(api, state, source, []).run_once()["waiting"] == 1
    assert not any(call[0] == "complete" for call in api.calls)
    assert api.assets == 0


def test_existing_server_chunk_hash_mismatch_is_not_silently_accepted(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    (source / "lid.obj").write_bytes(b"mesh")
    api = FakeApi()
    with State(tmp_path / "state") as state:
        sync = runner(api, state, source, [])
        file = snapshot(source, "lid.obj")
        metadata = sync.metadata(file)
        row = state.create(sync.namespace, file.relative, metadata)
        session = api.create(metadata, row["idempotency_key"])
        api.chunk(session["id"], 0, b"evil", hash_bytes(b"evil"))
        state.update(row, state="PAUSED", session_id=session["id"])
        with pytest.raises(StopSync) as caught:
            sync.run_once()
        assert caught.value.code == "CHUNK_MISMATCH"
    assert api.assets == 0


def test_glb_coordinate_convention_uses_meters_y_up(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    (source / "metric.glb").write_bytes(b"small mock")
    with State(tmp_path / "state") as state:
        sync = Sync(FakeApi(), state, source, "p", units="cm", up_axis="Z",
                    emit=lambda _: None)
        metadata = sync.metadata(snapshot(source, "metric.glb"))
        assert metadata["units"] == "m" and metadata["upAxis"] == "Y"


def test_once_does_not_report_complete_when_export_is_still_empty(tmp_path, monkeypatch):
    source = tmp_path / "source"
    source.mkdir()
    (source / "pending.obj").write_bytes(b"")

    class ScriptApi(FakeApi):
        def __init__(self, _endpoint):
            super().__init__()

        def login(self, _username, _password):
            return self.username

        def logout(self):
            pass

        def close(self):
            pass
    monkeypatch.setattr("aifix_capture.cli.Api", ScriptApi)
    monkeypatch.setenv("AIFIX_CAPTURE_PASSWORD", "test-process-only-password")
    assert main(["--once", "--directory", str(source), "--project", "p",
                 "--username", "alice", "--state-dir", str(tmp_path / "state"),
                 "--stable-seconds", "0.1"]) == 3
