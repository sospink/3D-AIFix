"""Bind a confirmed Tencent motion file to the compatible archived exhibit appearance."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

import numpy as np

from .exhibit.armadillo import attach
from .exhibit.gltf import Document

ARMADILLO_SHA = "b63bd28f5a731886b018f1bf462f67fa505eb72e45ffd8a46b36e0550f521e97"


def check_surface(source, appearance):
    def mesh(doc):
        p = doc.primitive
        return doc.array(p["attributes"]["POSITION"]), doc.array(p["indices"]).reshape(-1, 3)

    original, faces = mesh(source)
    target, tris = mesh(appearance)
    if len(faces) != len(tris) or len(target) > 3 * len(tris) or not np.isfinite(target).all():
        raise ValueError("EXHIBIT_MOTION_TOPOLOGY_MISMATCH")
    # Exact welded positions; UV seams may create new render vertices but not new faces.
    _, inverse = np.unique(np.concatenate([original, target]), axis=0, return_inverse=True)

    def topology(positions, indices):
        tri = positions[indices]
        start = tri.argmin(axis=1)
        oriented = np.take_along_axis(tri, (start[:, None] + np.arange(3)) % 3, axis=1)
        return oriented[np.lexsort(oriented.T)]

    if not np.array_equal(
        topology(inverse[: len(original)], faces), topology(inverse[len(original) :], tris)
    ):
        raise ValueError("EXHIBIT_MOTION_TOPOLOGY_MISMATCH")


def compatible_inputs(source: Path, appearance: Path):
    with source.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != ARMADILLO_SHA:
            raise ValueError("EXHIBIT_RIG_UNSUPPORTED")
    src = Document(source)
    dst = Document(appearance, replace_motion=True)
    check_surface(src, dst)
    default = "/Applications/Blender.app/Contents/MacOS/Blender"
    blender = (
        os.getenv("EXHIBIT_BLENDER")
        or shutil.which("blender")
        or (default if Path(default).exists() else None)
    )
    if not blender:
        raise ValueError("EXHIBIT_BLENDER_UNAVAILABLE")
    return dst, blender


def build_motion(source: Path, appearance: Path, motion: Path, output: Path):
    if not 64 <= motion.stat().st_size <= 100 * 1024 * 1024:
        raise ValueError("EXHIBIT_MOTION_SIZE")
    dst, blender = compatible_inputs(source, appearance)
    with tempfile.TemporaryDirectory() as tmp:
        tracks = Path(tmp) / "samples.json"
        script = Path(__file__).parent / "exhibit/blender_sample.py"
        command = [
            blender,
            "--background",
            "--factory-startup",
            "--disable-autoexec",
            "--python-exit-code",
            "17",
            "-P",
            str(script.resolve()),
            "--",
            str(motion.resolve()),
            str(tracks),
        ]
        subprocess.run(
            command,
            env={"HOME": tmp, "PATH": "/usr/bin:/bin", "TMPDIR": tmp},
            cwd=tmp,
            check=True,
            timeout=110,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        attach(dst, json.loads(tracks.read_text()))
        dst.save(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("source", "appearance", "motion", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    build_motion(**vars(parser.parse_args()))
