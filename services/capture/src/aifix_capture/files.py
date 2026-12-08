"""Bounded, no-follow local file reads and double stat/hash stability checks."""
from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass
import hashlib
import os
from pathlib import Path
import stat
import time
from typing import BinaryIO, Callable, Iterator

from .client import MAX_BYTES
from .errors import ConfigurationError, FileChanged, UnsafeFile

FORMATS = {".obj", ".stl", ".glb", ".ply"}
TEMP_SUFFIXES = (".tmp", ".part", ".partial", ".crdownload", "~", ".swp")


def root_directory(value: str | Path) -> Path:
    path = Path(value).expanduser().absolute()
    try:
        if path.is_symlink() or not path.is_dir():
            raise ConfigurationError("导出目录必须为实际目录，不能是符号链接。")
        return path.resolve(strict=True)
    except OSError as error:
        raise ConfigurationError("无法读取指定导出目录。") from error


def candidates(root: Path, recursive: bool = False, limit: int = 200) -> list[str]:
    found: list[str] = []

    def visit(descriptor: int, relative: Path) -> None:
        try:
            with os.scandir(descriptor) as entries:
                children = sorted(entries, key=lambda entry: entry.name)
            for entry in children:
                if entry.name.startswith(".") or entry.name.lower().endswith(TEMP_SUFFIXES):
                    continue
                if entry.is_symlink():
                    continue
                if entry.is_dir(follow_symlinks=False):
                    if recursive:
                        child = os.open(entry.name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW,
                                        dir_fd=descriptor)
                        try:
                            visit(child, relative / entry.name)
                        finally:
                            os.close(child)
                elif entry.is_file(follow_symlinks=False) and Path(entry.name).suffix.lower() in FORMATS:
                    found.append((relative / entry.name).as_posix())
                    if len(found) > limit:
                        raise ConfigurationError(f"每轮最多检查{limit}个模型，请缩小导出目录。")
        except OSError as error:
            raise UnsafeFile("导出目录在扫描期间变化或不可读取。") from error
    descriptor = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        visit(descriptor, Path())
    finally:
        os.close(descriptor)
    return found


@contextmanager
def open_safe(root: Path, relative: str) -> Iterator[BinaryIO]:
    parts = Path(relative).parts
    if not parts or Path(relative).is_absolute() or any(part in ("..", ".", "") for part in parts):
        raise UnsafeFile("文件路径超出选定导出目录。")
    descriptors: list[int] = []
    try:
        directory_flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
        current = os.open(root, directory_flags)
        descriptors.append(current)
        for part in parts[:-1]:
            current = os.open(part, directory_flags, dir_fd=current)
            descriptors.append(current)
        final = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=current)
        if not stat.S_ISREG(os.fstat(final).st_mode):
            os.close(final)
            raise UnsafeFile("仅支持普通模型文件。")
        with os.fdopen(final, "rb") as stream:
            yield stream
    except OSError as error:
        raise UnsafeFile("文件不存在、不可读或包含符号链接；已跳过。") from error
    finally:
        for descriptor in reversed(descriptors):
            os.close(descriptor)


def identity(value: os.stat_result) -> tuple[int, int, int, int]:
    return value.st_dev, value.st_ino, value.st_size, value.st_mtime_ns


def digest(stream: BinaryIO) -> str:
    value = hashlib.sha256()
    stream.seek(0)
    for block in iter(lambda: stream.read(1024 * 1024), b""):
        value.update(block)
    return value.hexdigest()


@dataclass(frozen=True)
class StableFile:
    relative: str
    size: int
    mtime_ns: int
    sha256: str
    identity: tuple[int, int, int, int]

    @property
    def filename(self) -> str:
        return Path(self.relative).name


def snapshot(root: Path, relative: str) -> StableFile | None:
    with open_safe(root, relative) as stream:
        before = os.fstat(stream.fileno())
        if before.st_size == 0:
            return None  # exporter may have just created the destination
        limit = 256 * 1024**2 if Path(relative).suffix.lower() in {".stl", ".glb"} else MAX_BYTES
        if before.st_size > limit:
            raise UnsafeFile(f"文件超过{limit // 1024**2}MiB平台上限，请在原厂软件分件导出。")
        sha = digest(stream)
        after = os.fstat(stream.fileno())
        if identity(before) != identity(after):
            return None
        return StableFile(relative, before.st_size, before.st_mtime_ns, sha, identity(before))


def stable_files(root: Path, *, seconds: float = 2, recursive: bool = False,
                 sleep: Callable[[float], None] = time.sleep
                 ) -> tuple[list[StableFile], list[str], list[tuple[str, str]]]:
    initial = {}
    rejected = []
    for name in candidates(root, recursive):
        try:
            initial[name] = snapshot(root, name)
        except UnsafeFile as error:
            rejected.append((name, str(error)))
    if initial:
        sleep(seconds)
    stable: list[StableFile] = []
    waiting: list[str] = []
    for name, first in initial.items():
        try:
            second = snapshot(root, name)
        except UnsafeFile:
            second = None
        if first is not None and first == second:
            stable.append(first)
        else:
            waiting.append(name)
    return stable, waiting, rejected


def assert_unchanged(root: Path, file: StableFile, stream: BinaryIO, *, full_hash: bool = False) -> None:
    if identity(os.fstat(stream.fileno())) != file.identity:
        raise FileChanged("原厂仍在修改文件，保留当前会话并等待下一轮。")
    with open_safe(root, file.relative) as current:
        if identity(os.fstat(current.fileno())) != file.identity:
            raise FileChanged("原文件已被替换，保留当前会话并等待下一轮。")
    if full_hash and digest(stream) != file.sha256:
        raise FileChanged("文件内容在上传期间变化，尚未提交完整资产。")
