"""Minimal generated-code contract. No credentials, network or reference geometry."""
from pathlib import Path
import json
import numpy as np


def load_input():
    with np.load("/input/mesh.npz", allow_pickle=False) as data:
        return (data["vertices"].copy(), data["faces"].copy(),
                [data[name].copy() for name in sorted(data.files) if name.startswith("loop_")])


def save_candidate(vertices, faces, report=None):
    vertices, faces = np.asarray(vertices, dtype=np.float64), np.asarray(faces)
    if (vertices.ndim != 2 or vertices.shape[1] != 3 or not np.isfinite(vertices).all()
            or len(vertices) > 200_000 or faces.ndim != 2 or faces.shape[1] != 3
            or len(faces) > 400_000 or not np.issubdtype(faces.dtype, np.integer)
            or np.any(faces < 0) or np.any(faces >= len(vertices))):
        raise ValueError("INVALID_OR_OVERSIZED_CANDIDATE")
    source_vertices, source_faces, _ = load_input()
    if (not np.array_equal(vertices[:len(source_vertices)], source_vertices)
            or not np.array_equal(faces[:len(source_faces)], source_faces)):
        raise ValueError("OBSERVED_GEOMETRY_MUST_BE_PRESERVED")
    np.savez("/output/candidate.npz", vertices=vertices, faces=faces.astype(np.int64))
    Path("/output/algorithm-report.json").write_text(
        json.dumps(report or {}, ensure_ascii=False, allow_nan=False))
