"""Build an independent display mesh from the verified full-resolution GLB."""

from pathlib import Path
import json
import struct
import subprocess
import sys

LOD_THRESHOLD = 1_000_000
TARGET_FACES = 200_000


def triangle_count(path):
    with path.open("rb") as stream:
        magic, version, length, chunk_length, chunk_type = struct.unpack("<4s4I", stream.read(20))
        if (
            magic != b"glTF"
            or version != 2
            or length != path.stat().st_size
            or chunk_type != 0x4E4F534A
            or chunk_length > 16 * 1024**2
        ):
            raise ValueError("INVALID_PREVIEW")
        doc = json.loads(stream.read(chunk_length))
    return sum(
        doc["accessors"][p["indices"]]["count"] // 3
        for mesh in doc["meshes"]
        for p in mesh["primitives"]
        if p.get("mode", 4) == 4
    )


def add_preview(files, source_role, face_count):
    if face_count <= LOD_THRESHOLD:
        return files
    full = Path(files[source_role])
    if full.suffix.lower() != ".glb":
        raise ValueError("FULL_RESOLUTION_GLB_REQUIRED")
    executable = Path(sys.executable).parent / "gltfpack"
    if not executable.is_file():
        raise ValueError("PREVIEW_TOOL_MISSING")
    preview = full.with_name("display-preview.glb")
    try:
        subprocess.run(
            [
                str(executable),
                "-i",
                str(full),
                "-o",
                str(preview),
                "-si",
                str(TARGET_FACES / face_count),
                "-slb",
                "-noq",
                "-km",
            ],
            check=True,
            timeout=120,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except (subprocess.SubprocessError, OSError) as exc:
        raise ValueError("PREVIEW_GENERATION_FAILED") from exc
    if not 0 < triangle_count(preview) < face_count:
        raise ValueError("PREVIEW_SIMPLIFICATION_FAILED")
    return {**files, "preview": preview}
