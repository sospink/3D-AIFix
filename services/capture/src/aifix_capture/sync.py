"""Sequential, resumable upload runner. Source files and completed assets are never modified."""
from __future__ import annotations

import hashlib
from pathlib import Path
import time
from typing import Any, Callable

from .client import Api, CHUNK_BYTES, safe_id
from .errors import FileChanged, RetryLater, StopSync
from .files import StableFile, assert_unchanged, open_safe, stable_files
from .state import State

Emitter = Callable[[dict[str, Any]], None]


def validate_session(session: Any, metadata: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(session, dict) or any(session.get(key) != value
                                            for key, value in metadata.items()):
        raise StopSync("PROTOCOL", "平台会话与原文件或导入设置不一致。")
    safe_id(session.get("id"))
    count = (metadata["sizeBytes"] + CHUNK_BYTES - 1) // CHUNK_BYTES
    if type(session.get("sizeBytes")) is not int \
            or type(session.get("chunkSizeBytes")) is not int \
            or type(session.get("chunkCount")) is not int \
            or session.get("chunkSizeBytes") != CHUNK_BYTES or session.get("chunkCount") != count:
        raise StopSync("PROTOCOL", "平台分块规格与客户端不一致。")
    if session.get("status") not in ("OPEN", "COMPLETED", "CANCELLED", "EXPIRED"):
        raise StopSync("PROTOCOL", "平台上传状态无效。")
    chunks = session.get("uploadedChunks")
    if not isinstance(chunks, list):
        raise StopSync("PROTOCOL", "平台分块清单无效。")
    seen = set()
    total = 0
    for chunk in chunks:
        if not isinstance(chunk, dict):
            raise StopSync("PROTOCOL", "平台分块清单无效。")
        index, size, sha = chunk.get("index"), chunk.get("sizeBytes"), chunk.get("sha256")
        if type(index) is not int or index < 0 or index >= count or index in seen:
            raise StopSync("PROTOCOL", "平台分块索引无效。")
        expected = min(CHUNK_BYTES, metadata["sizeBytes"] - index * CHUNK_BYTES)
        if type(size) is not int or size != expected or not isinstance(sha, str) or len(sha) != 64 \
                or any(char not in "0123456789abcdef" for char in sha):
            raise StopSync("PROTOCOL", "平台分块校验信息无效。")
        seen.add(index)
        total += size
    if type(session.get("uploadedBytes")) is not int or session["uploadedBytes"] != total:
        raise StopSync("PROTOCOL", "平台上传进度与分块清单不一致。")
    return session


class Sync:
    def __init__(self, api: Api, state: State, root: Path, project: str, *,
                 units: str, up_axis: str, emit: Emitter, new_session: bool = False,
                 recursive: bool = False, stable_seconds: float = 2, max_attempts: int = 3,
                 sleep: Callable[[float], None] = time.sleep):
        self.api, self.state, self.root, self.project = api, state, root, project
        self.units, self.up_axis, self.emit = units, up_axis, emit
        self.new_session, self.recursive, self.stable_seconds = new_session, recursive, stable_seconds
        self.max_attempts, self.sleep = max_attempts, sleep
        self.namespace = state.register_namespace(api.base, api.username, project, root)

    def metadata(self, file: StableFile) -> dict[str, Any]:
        # GLB has a fixed metric/Y-up coordinate convention, matching the Web importer.
        glb = Path(file.filename).suffix.lower() == ".glb"
        return {
            "projectId": self.project, "name": Path(file.filename).stem[:160].strip(),
            "filename": file.filename, "sizeBytes": file.size, "sha256": file.sha256,
            "units": "m" if glb else self.units, "upAxis": "Y" if glb else self.up_axis,
            "sourceType": "SCAN",
        }

    def run_once(self) -> dict[str, int]:
        files, waiting, rejected = stable_files(self.root, seconds=self.stable_seconds,
                                               recursive=self.recursive, sleep=self.sleep)
        counts = {"completed": 0, "unchanged": 0, "waiting": len(waiting),
                  "rejected": len(rejected)}
        for relative, message in rejected:
            self.emit({"event": "FILE_REJECTED", "path": relative, "message": message})
        for relative in waiting:
            self.emit({"event": "WAITING_FOR_EXPORT", "path": relative})
        for file in files:
            try:
                outcome = self.sync_file(file)
                counts[outcome] += 1
            except FileChanged:
                counts["waiting"] += 1
                self.emit({"event": "WAITING_FOR_EXPORT", "path": file.relative})
        self.emit({"event": "SCAN_COMPLETE", **counts})
        return counts

    def sync_file(self, file: StableFile) -> str:
        metadata = self.metadata(file)
        record = self.state.latest(self.namespace, file.relative, metadata)
        if record and record["state"] == "COMPLETED":
            self.emit({"event": "ALREADY_SYNCED", "path": file.relative, "assetId": record["asset_id"]})
            return "unchanged"
        if record is None:
            record = self.state.create(self.namespace, file.relative, metadata, mtime_ns=file.mtime_ns)
        try:
            for attempt in range(self.max_attempts):
                try:
                    self._transfer(file, metadata, record)
                    return "completed"
                except RetryLater:
                    record = self.state.update(record, state="PAUSED", error="CONNECTION")
                    if attempt + 1 == self.max_attempts:
                        raise
                    self.emit({"event": "RETRY_SAME_SESSION", "path": file.relative,
                               "attempt": attempt + 2})
                    self.sleep(min(2 ** attempt, 4))
                # A response may be lost after a write. Always reload the durable
                # record and server session before deciding which mutation remains.
                record = self.state.latest(self.namespace, file.relative, metadata)
        except FileChanged:
            self.state.update(record, state="PAUSED", error="FILE_CHANGED")
            raise
        except KeyboardInterrupt:
            self.state.update(record, state="PAUSED", error="INTERRUPTED")
            raise
        except StopSync as error:
            self.state.update(record, state="BLOCKED", error=error.code)
            raise
        except RetryLater:
            self.state.update(record, state="PAUSED", error="CONNECTION")
            raise
        raise AssertionError("No upload attempt was made")

    def _transfer(self, file: StableFile, metadata: dict[str, Any], record: dict) -> None:
        with open_safe(self.root, file.relative) as stream:
            assert_unchanged(self.root, file, stream, full_hash=True)
            if record["session_id"]:
                session = self.api.get(record["session_id"])
            else:
                session = self.api.create(metadata, record["idempotency_key"])
            session = validate_session(session, metadata)
            record = self.state.update(record, state="UPLOADING", session_id=session["id"])
            if session["status"] in ("CANCELLED", "EXPIRED"):
                if not self.new_session:
                    raise StopSync(session["status"],
                                   "原上传会话已取消或过期；核对后可显式加--new-session重新申请。")
                record = self.state.create(self.namespace, file.relative, metadata,
                                           mtime_ns=file.mtime_ns)
                session = validate_session(self.api.create(metadata, record["idempotency_key"]),
                                           metadata)
                record = self.state.update(record, state="UPLOADING", session_id=session["id"])
            if session["status"] == "COMPLETED":
                self._finish(file, record)
                return
            if session["status"] != "OPEN":
                raise StopSync("CONFLICT", "新会话不处于可上传状态。")
            chunks = {chunk["index"]: chunk for chunk in session["uploadedChunks"]}
            for index in range(session["chunkCount"]):
                assert_unchanged(self.root, file, stream)
                stream.seek(index * CHUNK_BYTES)
                data = stream.read(min(CHUNK_BYTES, file.size - index * CHUNK_BYTES))
                sha = hashlib.sha256(data).hexdigest()
                if index in chunks:
                    if chunks[index]["sha256"] != sha:
                        raise StopSync("CHUNK_MISMATCH", "平台已收分块与原文件不同，未继续上传。")
                else:
                    session = validate_session(self.api.chunk(session["id"], index, data, sha),
                                               metadata)
                    if session["status"] != "OPEN":
                        raise StopSync("CONFLICT", "上传过程中会话状态改变，请核对后重新运行。")
                    chunks = {chunk["index"]: chunk for chunk in session["uploadedChunks"]}
                    if index not in chunks or chunks[index]["sha256"] != sha:
                        raise StopSync("PROTOCOL", "本次分块尚未得到一致确认，未继续提交。")
                self.emit({"event": "UPLOAD_PROGRESS", "path": file.relative,
                           "uploadedBytes": session["uploadedBytes"], "totalBytes": file.size,
                           "sessionId": session["id"]})
            assert_unchanged(self.root, file, stream, full_hash=True)
            self._finish(file, record)

    def _finish(self, file: StableFile, record: dict) -> None:
        result = self.api.complete(record["session_id"])
        if not isinstance(result, dict):
            raise StopSync("PROTOCOL", "平台未返回已创建的资产。")
        asset_id = safe_id(result.get("id"))
        self.state.update(record, state="COMPLETED", asset_id=asset_id)
        self.emit({"event": "ASSET_CREATED", "path": file.relative, "assetId": asset_id,
                   "sessionId": record["session_id"],
                   "note": "文件已接入并排队分析，不代表AI修复已完成"})
