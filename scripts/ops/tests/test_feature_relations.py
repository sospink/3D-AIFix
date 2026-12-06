"""Recovery retains optional feature provenance while accepting older backups."""
from contextlib import closing
import sqlite3
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backup import RELATIONS, relations  # noqa: E402


@pytest.fixture
def database():
    connection = sqlite3.connect(":memory:")
    connection.executescript("""
        CREATE TABLE projects(id TEXT);
        CREATE TABLE project_download_policies(project_id TEXT);
        CREATE TABLE assets(id TEXT, project_id TEXT);
        CREATE TABLE asset_versions(id TEXT, asset_id TEXT);
        CREATE TABLE asset_references(id TEXT, asset_id TEXT, asset_version_id TEXT,
            reference_kind TEXT, sha256 TEXT, deleted BOOLEAN);
        CREATE TABLE task_runs(id TEXT, task_type TEXT, asset_id TEXT, input_version_id TEXT,
            project_id TEXT, owner_username TEXT);
        CREATE TABLE vision_requests(id TEXT, project_id TEXT, asset_id TEXT,
            asset_version_id TEXT, reference_id TEXT, task_id TEXT,
            source_sha256 TEXT, requested_by TEXT, applied_reference_id TEXT);
        CREATE TABLE archives(id TEXT, project_id TEXT, asset_id TEXT);
        CREATE TABLE archive_blockchain_evidence(archive_id TEXT, project_id TEXT, asset_id TEXT);
        INSERT INTO projects VALUES('project');
        INSERT INTO project_download_policies VALUES('project');
        INSERT INTO assets VALUES('asset','project');
        INSERT INTO asset_versions VALUES('version','asset');
        INSERT INTO asset_references VALUES('image','asset','version','IMAGE','sha',true);
        INSERT INTO asset_references VALUES('note','asset','version','NOTE',NULL,true);
        INSERT INTO task_runs VALUES('task','REFERENCE_VISION','asset','version','project','actor');
        INSERT INTO vision_requests VALUES('request','project','asset','version','image','task','sha','actor','note');
        INSERT INTO archives VALUES('archive','project','asset');
        INSERT INTO archive_blockchain_evidence VALUES('archive','project','asset');
    """)
    yield connection
    connection.close()


@pytest.mark.parametrize("relation,mutation", [
    ("download_policy_project", "UPDATE project_download_policies SET project_id='missing'"),
    ("vision_asset_project", "UPDATE vision_requests SET project_id='other'"),
    ("vision_input_version", "UPDATE vision_requests SET asset_version_id='missing'"),
    ("vision_source_reference", "UPDATE asset_references SET sha256='changed' WHERE id='image'"),
    ("vision_source_reference", "UPDATE asset_references SET sha256=NULL WHERE id='image'"),
    ("vision_source_reference", "UPDATE asset_references SET asset_id='other' WHERE id='image'"),
    ("vision_task", "UPDATE task_runs SET task_type='AGENT_PLAN'"),
    ("vision_task", "UPDATE task_runs SET owner_username='other'"),
    ("vision_task", "UPDATE task_runs SET asset_id=NULL"),
    ("vision_applied_note", "UPDATE asset_references SET reference_kind='IMAGE' WHERE id='note'"),
    ("evidence_archive", "UPDATE archive_blockchain_evidence SET archive_id='missing'"),
    ("evidence_archive", "UPDATE archive_blockchain_evidence SET project_id='other-project'"),
    ("evidence_archive", "UPDATE archive_blockchain_evidence SET asset_id='other-asset'"),
])
def test_recovery_rejects_mismatched_optional_feature_relations(database, relation, mutation):
    query = RELATIONS[relation][2]
    # Soft-deleted source images/notes intentionally remain valid history.
    assert database.execute(query).fetchone()[0] == 0
    database.execute(mutation)
    assert database.execute(query).fetchone()[0] == 1


def test_v9_evidence_relationship_is_included_in_restore_checks(database):
    connection = SimpleNamespace(cursor=lambda: closing(database.cursor()))
    state = {"archive_blockchain_evidence": {}, "archives": {}}
    assert relations(connection, state) == {"evidence_archive": 0}
    database.execute("DELETE FROM archives")
    assert relations(connection, state) == {"evidence_archive": 1}


@pytest.mark.parametrize("missing", ["archive_blockchain_evidence", "archives"])
def test_optional_evidence_check_skips_tables_absent_from_older_backups(database, missing):
    database.execute(f"DROP TABLE {missing}")
    state = {table: {} for table in ("archive_blockchain_evidence", "archives") if table != missing}
    connection = SimpleNamespace(cursor=lambda: closing(database.cursor()))
    assert relations(connection, state) == {}
