"""Private local resume ledger. Stores metadata and IDs, never passwords, cookies or CSRF."""
from __future__ import annotations

from contextlib import AbstractContextManager
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import stat
import time
from typing import Any
import uuid

from .errors import ConfigurationError
from .files import linked


def lock_file(fd: int, *, release: bool = False):
    if os.name == "nt":
        import msvcrt
        os.lseek(fd, 0, os.SEEK_SET)
        msvcrt.locking(fd, msvcrt.LK_UNLCK if release else msvcrt.LK_NBLCK, 1)
    else:
        import fcntl
        fcntl.flock(fd, fcntl.LOCK_UN if release else fcntl.LOCK_EX | fcntl.LOCK_NB)


def canonical(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


class State(AbstractContextManager):
    def __init__(self, directory: Path):
        self.directory = directory.expanduser().absolute()
        self.lock = None
        self.db = None
        if linked(self.directory):
            raise ConfigurationError("状态目录不能是符号链接。")
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        if os.name != "nt":
            os.chmod(self.directory, 0o700)
        flags = os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0)
        lock_path = self.directory / "capture.lock"
        if linked(lock_path):
            raise ConfigurationError("状态锁文件不能是链接。")
        try:
            self.lock = os.fdopen(os.open(lock_path, flags, 0o600), "r+b")
            if os.name != "nt":
                os.chmod(lock_path, 0o600)
            lock_file(self.lock.fileno())
        except (OSError, BlockingIOError) as error:
            if self.lock:
                self.lock.close()
            raise ConfigurationError("另一个同步进程正在使用此状态目录，或目录不可写。") from error
        database = self.directory / "capture.sqlite3"
        if linked(database):
            self.close()
            raise ConfigurationError("状态数据库不能是符号链接。")
        descriptor = os.open(database, flags, 0o600)
        os.close(descriptor)
        if os.name != "nt":
            os.chmod(database, 0o600)
        self.db = sqlite3.connect(database)
        self.db.row_factory = sqlite3.Row
        self.db.execute("""
            CREATE TABLE IF NOT EXISTS uploads(
              id INTEGER PRIMARY KEY AUTOINCREMENT, namespace TEXT NOT NULL,
              fingerprint TEXT NOT NULL, relative_path TEXT NOT NULL,
              metadata_json TEXT NOT NULL, idempotency_key TEXT NOT NULL UNIQUE,
              session_id TEXT, asset_id TEXT, state TEXT NOT NULL, error_code TEXT,
              created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
              mtime_ns INTEGER NOT NULL DEFAULT 0
            )
        """)
        self.db.execute("""
            CREATE INDEX IF NOT EXISTS uploads_fingerprint
              ON uploads(namespace,fingerprint,id DESC)
        """)
        if "mtime_ns" not in {row[1] for row in self.db.execute("PRAGMA table_info(uploads)")}:
            self.db.execute("ALTER TABLE uploads ADD COLUMN mtime_ns INTEGER NOT NULL DEFAULT 0")
        self.db.execute("""
            CREATE TABLE IF NOT EXISTS namespaces(
              id TEXT PRIMARY KEY, endpoint TEXT NOT NULL, username TEXT NOT NULL,
              project_id TEXT NOT NULL, directory TEXT NOT NULL
            )
        """)
        self.db.commit()

    def close(self) -> None:
        if self.db is not None:
            self.db.close()
            self.db = None
        if self.lock is not None:
            lock_file(self.lock.fileno(), release=True)
            self.lock.close()
            self.lock = None

    def __exit__(self, *_args: Any) -> None:
        self.close()

    @staticmethod
    def namespace(base: str, username: str, project: str, root: Path) -> str:
        return hashlib.sha256(canonical({
            "endpoint": base, "username": username, "projectId": project, "directory": str(root),
        }).encode()).hexdigest()

    @staticmethod
    def fingerprint(relative: str, metadata: dict[str, Any]) -> str:
        return hashlib.sha256(canonical({"path": relative, "metadata": metadata}).encode()).hexdigest()

    def register_namespace(self, base: str, username: str, project: str, root: Path) -> str:
        namespace = self.namespace(base, username, project, root)
        self.db.execute("INSERT OR IGNORE INTO namespaces VALUES(?,?,?,?,?)",
                        (namespace, base, username, project, str(root)))
        self.db.commit()
        return namespace

    def latest(self, namespace: str, relative: str, metadata: dict[str, Any]) -> dict | None:
        row = self.db.execute("""
            SELECT * FROM uploads WHERE namespace=? AND fingerprint=? ORDER BY id DESC LIMIT 1
        """, (namespace, self.fingerprint(relative, metadata))).fetchone()
        return dict(row) if row is not None else None

    def create(self, namespace: str, relative: str, metadata: dict[str, Any], *,
               mtime_ns: int = 0) -> dict:
        now = int(time.time())
        key = str(uuid.uuid4())
        cursor = self.db.execute("""
            INSERT INTO uploads(namespace,fingerprint,relative_path,metadata_json,idempotency_key,
                                state,created_at,updated_at,mtime_ns)
            VALUES(?,?,?,?,?,'PENDING',?,?,?)
        """, (namespace, self.fingerprint(relative, metadata), relative, canonical(metadata), key,
              now, now, mtime_ns))
        self.db.commit()
        return dict(self.db.execute("SELECT * FROM uploads WHERE id=?", (cursor.lastrowid,)).fetchone())

    def update(self, row: dict, *, state: str, session_id: str | None = None,
               asset_id: str | None = None, error: str | None = None) -> dict:
        self.db.execute("""
            UPDATE uploads SET state=?, session_id=COALESCE(?,session_id),
              asset_id=COALESCE(?,asset_id),error_code=?,updated_at=? WHERE id=?
        """, (state, session_id, asset_id, error, int(time.time()), row["id"]))
        self.db.commit()
        return dict(self.db.execute("SELECT * FROM uploads WHERE id=?", (row["id"],)).fetchone())

    def list(self, namespace: str) -> list[dict]:
        rows = self.db.execute("""
            SELECT relative_path,state,session_id,asset_id,error_code,created_at,updated_at,
                   metadata_json,mtime_ns FROM uploads WHERE namespace=? ORDER BY id DESC LIMIT 200
        """, (namespace,)).fetchall()
        result = []
        for row in rows:
            item = dict(row)
            metadata = json.loads(item.pop("metadata_json"))
            item.update({key: metadata[key] for key in ("sizeBytes", "sha256", "units", "upAxis")})
            result.append(item)
        return result

    def permissions(self) -> dict[str, int]:
        return {path.name: stat.S_IMODE(path.stat().st_mode)
                for path in self.directory.iterdir() if path.is_file()}
