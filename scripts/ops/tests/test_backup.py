import hashlib
import io
import socket
import sys
from pathlib import Path
from unittest.mock import patch

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import backup


def sealed(root, manifest):
    for name in ("manifest.json", "manifest.sha256"):
        (root / name).unlink(missing_ok=True)
    value = (backup.canonical(manifest) + "\n").encode()
    backup.private_write(root / "manifest.json", value)
    backup.private_write(root / "manifest.sha256", (hashlib.sha256(value).hexdigest() + "\n").encode())


@pytest.fixture
def bundle(tmp_path):
    root = backup.private_directory(tmp_path / "backup", new=True)
    backup.private_directory(root / "objects", new=True)
    backup.private_write(root / "database.sql", b"CREATE TABLE test(id INT);\n")
    backup.private_write(root / "objects/00000000.bin", b"mesh-content")
    sql_size, sql_sha = backup.hash_file(root / "database.sql")
    size, digest = backup.hash_file(root / "objects/00000000.bin")
    item = {
        "path": "objects/00000000.bin", "key": "source/project/model.obj",
        "byteSize": size, "sha256": digest, "etag": '"test"',
        "lastModified": "2026-12-06T00:00:00+00:00",
        "contentType": "application/octet-stream",
    }
    manifest = {
        "schemaVersion": 1, "kind": "REFORM_COLD_BACKUP",
        "createdAt": "2026-12-06T00:00:00+00:00",
        "database": backup.DATABASE, "bucket": backup.BUCKET, "quiesced": True,
        "containsCredentialsFile": False,
        "sql": {"path": "database.sql", "byteSize": sql_size, "sha256": sql_sha},
        "objects": [item], "objectCount": 1, "objectBytes": size,
        "tables": {"test": {"rows": 0, "columns": ["id"],
                            "rowDigestXor": "0" * 64, "rowDigestSum": "0" * 64}},
        "relations": {}, "referencedObjects": [
            {"key": item["key"], "byteSize": size, "sha256": digest},
        ],
    }
    sealed(root, manifest)
    return root, manifest


def test_complete_backup_verifies_without_contacting_any_service(bundle):
    root, manifest = bundle
    with patch.object(backup, "database_connection", side_effect=AssertionError), \
            patch.object(backup, "s3_client", side_effect=AssertionError):
        assert backup.verify_backup(root) == manifest
    assert root.stat().st_mode & 0o777 == 0o700
    for file in root.rglob("*"):
        if file.is_file():
            assert file.stat().st_mode & 0o777 == 0o600


def test_v9_backup_requires_evidence_archive_linkage_but_v8_remains_valid(bundle):
    root, manifest = bundle
    # Earlier backups do not need verification state for a table they never had.
    assert backup.verify_backup(root) == manifest
    table = {
        "rows": 0, "columns": ["id"],
        "rowDigestXor": "0" * 64, "rowDigestSum": "0" * 64,
    }
    manifest["tables"].update(archives=dict(table), archive_blockchain_evidence=dict(table))
    sealed(root, manifest)
    with pytest.raises(backup.RecoveryError, match="blockchain evidence/archive linkage"):
        backup.verify_backup(root)
    manifest["relations"]["evidence_archive"] = 0
    sealed(root, manifest)
    assert backup.verify_backup(root) == manifest


@pytest.mark.parametrize("path", [
    "../outside", "/etc/passwd", "objects/../../database.sql",
    "objects\\00000000.bin", "objects//00000000.bin", "./database.sql",
    "", "objects/../database.sql",
])
def test_unsafe_paths_are_rejected(bundle, path):
    root, manifest = bundle
    manifest["objects"][0]["path"] = path
    sealed(root, manifest)
    with pytest.raises(backup.RecoveryError):
        backup.verify_backup(root)


def test_symlink_and_archive_input_are_never_extracted(bundle, tmp_path):
    root, _ = bundle
    (tmp_path / "alias").symlink_to(root, target_is_directory=True)
    with pytest.raises(backup.RecoveryError):
        backup.verify_backup(tmp_path / "alias")
    target = root / "objects/00000000.bin"
    content = target.read_bytes()
    target.unlink()
    outside = tmp_path / "outside"
    outside.write_bytes(content)
    target.symlink_to(outside)
    with pytest.raises(backup.RecoveryError):
        backup.verify_backup(root)
    tar = tmp_path / "backup.tar"
    tar.write_bytes(b"not-an-archive")
    with pytest.raises(backup.RecoveryError, match="not extracted"):
        backup.verify_backup(tar)


@pytest.mark.parametrize("kind", ["manifest", "sql", "object", "extra", "incomplete"])
def test_changed_or_incomplete_backup_fails(bundle, kind):
    root, _ = bundle
    if kind == "manifest":
        with (root / "manifest.json").open("ab") as output:
            output.write(b" ")
    elif kind == "sql":
        with (root / "database.sql").open("ab") as output:
            output.write(b"DROP DATABASE reform_aifix;\n")
    elif kind == "object":
        (root / "objects/00000000.bin").write_bytes(b"changed")
    elif kind == "extra":
        (root / ".env.local").write_bytes(b"should never be packaged")
    else:
        (root / "INCOMPLETE").touch()
    with pytest.raises(backup.RecoveryError):
        backup.verify_backup(root)


@pytest.mark.parametrize("mutation", [
    lambda value: value.update(database="another_project"),
    lambda value: value.update(bucket="another-bucket"),
    lambda value: value.update(quiesced=False),
    lambda value: value.update(containsCredentialsFile=True),
    lambda value: value.update(schemaVersion=True),
    lambda value: value.update(objectCount=2),
    lambda value: value.update(objectBytes=0),
    lambda value: value["objects"].append(dict(value["objects"][0])),
    lambda value: value["objects"][0].update(byteSize=True),
    lambda value: value["objects"][0].update(sha256="not-a-sha"),
    lambda value: value["objects"][0].update(path=[]),
    lambda value: value["tables"]["test"].update(rows=-1),
    lambda value: value["tables"]["test"].update(rowDigestXor="bad"),
    lambda value: value.update(relations={"unknown": 0}),
    lambda value: value["referencedObjects"][0].update(sha256="0" * 64),
    lambda value: value["referencedObjects"][0].update(key="missing-key"),
])
def test_scope_counts_and_linkage_are_strict(bundle, mutation):
    root, manifest = bundle
    mutation(manifest)
    sealed(root, manifest)
    with pytest.raises(backup.RecoveryError):
        backup.verify_backup(root)


def test_cold_backup_refuses_reachable_or_unknown_api():
    with patch.object(socket, "create_connection") as connect:
        with pytest.raises(backup.RecoveryError, match="still reachable"):
            backup.assert_api_stopped({})
        connect.return_value.close.assert_called_once()
    for error in (TimeoutError(), socket.gaierror(), OSError()):
        with patch.object(socket, "create_connection", side_effect=error):
            with pytest.raises(backup.RecoveryError, match="could not be established"):
                backup.assert_api_stopped({})
    with patch.object(socket, "create_connection", side_effect=ConnectionRefusedError()):
        backup.assert_api_stopped({})


def test_without_quiesced_no_connections_or_output_are_created(tmp_path):
    with patch.object(backup, "config", side_effect=AssertionError):
        with pytest.raises(backup.RecoveryError, match="--quiesced"):
            backup.create_backup(tmp_path / "new", quiesced=False)
    assert not (tmp_path / "new").exists()


def test_database_fingerprint_is_row_order_independent():
    class Cursor:
        def __init__(self, rows):
            self.rows = rows
            self.description = [("id",), ("value",)]

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def execute(self, query, *_):
            self.query = query

        def fetchone(self):
            return (backup.DATABASE,)

        def fetchall(self):
            return [("sample",)]

        def __iter__(self):
            return iter(self.rows)

    class Connection:
        def __init__(self, rows):
            self.rows = rows

        def cursor(self, *_):
            return Cursor(self.rows)

    rows = [(1, b"first"), (2, b"second")]
    first = backup.table_state(Connection(rows))
    assert first == backup.table_state(Connection(list(reversed(rows))))
    assert first != backup.table_state(Connection(rows + [rows[0]]))


def test_sandbox_never_cleans_unowned_resources(tmp_path):
    with patch.object(backup, "ROOT", tmp_path):
        sandbox = backup.Sandbox()
        sandbox.containers = ["foreign-container"]
        sandbox.volumes = ["foreign-volume"]
        sandbox.network = "foreign-network"
        calls = []

        def docker(*arguments, **_):
            calls.append(arguments)
            return b"different-owner\n"

        sandbox.docker = docker
        with pytest.raises(backup.RecoveryError, match="manual cleanup"):
            sandbox.cleanup()
        assert not any("rm" in call for call in calls)
        assert not sandbox.runtime.exists()


def test_operational_error_does_not_echo_stderr():
    result = type("Result", (), {"returncode": 1, "stdout": b"", "stderr": b"secret-value"})()
    with patch.object(backup.subprocess, "run", return_value=result):
        with pytest.raises(backup.RecoveryError) as caught:
            backup.run(["known-command"])
    assert "secret-value" not in str(caught.value)


def test_internal_verifier_refuses_arbitrary_database_or_bucket_target(tmp_path):
    for config in (
        {},
        {"AIFIX_RECOVERY_SANDBOX": "a" * 12, "DB_HOST": "127.0.0.1",
         "S3_ENDPOINT": "http://127.0.0.1:9000"},
        {"AIFIX_RECOVERY_SANDBOX": "a" * 12, "DB_HOST": "reform-recovery-" + "a" * 12 + "-mysql",
         "S3_ENDPOINT": "http://source.example:9000"},
    ):
        with patch.object(backup, "verify_backup", side_effect=AssertionError):
            with pytest.raises(backup.RecoveryError, match="sandbox addresses"):
                backup.verify_restored(tmp_path, config)


def test_cold_create_produces_verifiable_private_bundle_without_credentials(tmp_path):
    class Connection:
        def close(self):
            pass

    class Storage:
        def get_bucket_versioning(self, **_):
            return {}

        def get_object(self, **_):
            return {"Body": io.BytesIO(b"mesh"), "ContentType": "model/obj",
                    "Metadata": {"purpose": "test"}}

        def close(self):
            pass

    env = {"DB_USERNAME": "app", "DB_PASSWORD": "private-test-password"}
    state = {"sample": {"rows": 0, "columns": ["id"],
                        "rowDigestXor": "0" * 64, "rowDigestSum": "0" * 64}}
    items = [{"key": "source/model.obj", "byteSize": 4, "etag": '"one"',
              "lastModified": "2026-12-06T00:00:00+00:00"}]
    commands = []

    def command(arguments, **kwargs):
        commands.append(arguments)
        assert "private-test-password" not in " ".join(arguments)
        assert kwargs["env"]["MYSQL_PWD"] == "private-test-password"
        kwargs["stdout"].write(b"CREATE TABLE sample(id INT);\n")
        return b""

    with patch.object(backup, "assert_api_stopped") as stopped, \
            patch.object(backup, "assert_idle") as idle, \
            patch.object(backup, "database_connection", return_value=Connection()), \
            patch.object(backup, "s3_client", return_value=Storage()), \
            patch.object(backup, "table_state", return_value=state), \
            patch.object(backup, "relations", return_value={}), \
            patch.object(backup, "object_references", return_value=[]), \
            patch.object(backup, "inventory", side_effect=lambda _: [dict(row) for row in items]), \
            patch.object(backup.shutil, "which", return_value="/known/mysqldump"), \
            patch.object(backup, "run", side_effect=command):
        result = backup.create_backup(tmp_path / "private", quiesced=True, env=env)
    assert stopped.call_count == 2 and idle.call_count == 2
    manifest = backup.verify_backup(Path(result["path"]))
    assert manifest["objects"][0]["metadata"] == {"purpose": "test"}
    assert commands[0][1:3] == ["--no-defaults", "--no-login-paths"]
    assert "private-test-password" not in (Path(result["path"]) / "manifest.json").read_text()
    assert not list(Path(result["path"]).rglob(".env*"))


def test_versioned_bucket_is_refused_without_creating_partial_backup(tmp_path):
    class Storage:
        def get_bucket_versioning(self, **_):
            return {"Status": "Enabled"}

        def close(self):
            pass

    connection = type("Connection", (), {"close": lambda _: None})()
    with patch.object(backup, "assert_api_stopped"), patch.object(backup, "assert_idle"), \
            patch.object(backup, "database_connection", return_value=connection), \
            patch.object(backup, "s3_client", return_value=Storage()):
        with pytest.raises(backup.RecoveryError, match="Versioned buckets"):
            backup.create_backup(tmp_path / "private", quiesced=True, env={"safe": "test"})
    assert not (tmp_path / "private").exists()


def test_verifier_error_does_not_echo_sdk_private_details(capsys):
    with patch.object(backup, "verify_restored", side_effect=RuntimeError("credential-value")):
        with pytest.raises(SystemExit) as stopped:
            backup.inside_main()
    assert stopped.value.code == 2
    output = capsys.readouterr().out
    assert "credential-value" not in output
    assert '"failureType": "RuntimeError"' in output


def test_linked_private_verification_view_cleanup_keeps_original_data(tmp_path):
    source = tmp_path / "backup-file"
    backup.private_write(source, b"private-original")
    copy = tmp_path / "view-file"
    backup.private_link_or_copy(source, copy)
    assert copy.read_bytes() == source.read_bytes()
    copy.unlink()
    assert source.read_bytes() == b"private-original"
