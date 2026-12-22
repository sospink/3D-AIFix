"""Controlled SQL regression for nullable foreign-key columns in QA cleanup.

Uses an in-memory disposable database; no business DB, S3 or trace writes.
Run directly with the project's Python interpreter.
"""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[3]
SPEC = spec_from_file_location("cleanup_p1", ROOT / "backend/scripts/presentation/cleanup_p1.py")
cleanup = module_from_spec(SPEC)
SPEC.loader.exec_module(cleanup)


class NullableScopeTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("CREATE TABLE files(id TEXT,asset_id TEXT,task_id TEXT,object_key TEXT)")
        self.db.executemany("INSERT INTO files VALUES(?,?,?,?)", [
            ("qa", "qa-asset", "qa-task", "shared"),
            ("source", "formal-asset", None, "shared"),
            ("canonical", "formal-asset", "formal-task", "other"),
            ("unassigned", None, None, "pending"),
        ])
        self.expression, self.values = cleanup.combine(
            cleanup.condition("asset_id", ["qa-asset"]),
            cleanup.condition("task_id", ["qa-task"]))
        self.expression = self.expression.replace("%s", "?")

    def tearDown(self):
        self.db.close()

    def test_nullable_source_rows_are_part_of_the_protected_complement(self):
        rows = self.db.execute(
            "SELECT id FROM files WHERE " + cleanup.outside_scope(self.expression),
            self.values).fetchall()
        self.assertEqual({row[0] for row in rows}, {"source", "canonical", "unassigned"})
        selected = self.db.execute("SELECT id FROM files WHERE " + self.expression,
                                   self.values).fetchall()
        self.assertEqual({row[0] for row in selected}, {"qa"})
        self.assertEqual(len(rows) + len(selected), 4)

    def test_shared_object_reference_is_detected_when_its_task_id_is_null(self):
        count = self.db.execute(
            "SELECT COUNT(*) FROM files WHERE object_key=? AND "
            + cleanup.outside_scope(self.expression), ["shared", *self.values]).fetchone()[0]
        self.assertEqual(count, 1)
        legacy = self.db.execute(
            "SELECT COUNT(*) FROM files WHERE object_key=? AND NOT (" + self.expression + ")",
            ["shared", *self.values]).fetchone()[0]
        self.assertEqual(legacy, 0, "Regression fixture must exercise the original NULL gap")

    def test_external_child_dependency_is_detected_with_nullable_scope_columns(self):
        self.db.execute("CREATE TABLE parents(id TEXT)")
        self.db.execute("INSERT INTO parents VALUES('qa-parent')")
        self.db.execute("ALTER TABLE files ADD COLUMN parent_id TEXT")
        self.db.execute("UPDATE files SET parent_id='qa-parent' WHERE id='source'")
        child_expression = self.expression.replace("`asset_id`", "c.`asset_id`").replace(
            "`task_id`", "c.`task_id`")
        count = self.db.execute(
            "SELECT COUNT(*) FROM files c JOIN parents p ON c.parent_id=p.id "
            "WHERE p.id=? AND " + cleanup.outside_scope(child_expression),
            ["qa-parent", *self.values]).fetchone()[0]
        self.assertEqual(count, 1)


if __name__ == "__main__":
    unittest.main()
