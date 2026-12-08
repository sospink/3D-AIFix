"""Prepare an isolated closed ROI and score a frozen SeMIGCN run against hidden geometry.

Run with the Worker interpreter. The inference process receives only the roi/ directory.
The probe uses source geometry in millimetres; the radius of the synthetic ROI is 10 mm.
"""

import argparse
import json
from pathlib import Path
import numpy as np
import trimesh
from aifix_worker.geometry.mesh_core import Mesh, boundary_loops
from aifix_worker.geometry.multi_boundary import _collar, _fill_one
from evaluate_withheld_patch import sample_surface, surface_distance


def prepare(root):
    import hashlib

    roi = root / "roi"
    roi.mkdir(parents=True, exist_ok=False)
    truth = trimesh.creation.icosphere(subdivisions=3, radius=10)
    hidden = np.any(truth.vertices[truth.faces, 2] > 8, axis=1)
    mask = ~hidden
    used, inverse = np.unique(truth.faces[mask], return_inverse=True)
    obs = Mesh(truth.vertices[used], inverse.reshape(-1, 3))
    obs.write_obj(roi / "roi_original.obj")
    (ring,) = boundary_loops(obs)
    new, added = _fill_one(obs, _collar(obs, ring), len(obs.vertices), True)
    initial = Mesh(np.vstack((obs.vertices, new)), np.vstack((obs.faces, added)))
    initial.write_obj(roi / "roi_initial.obj")
    smoothed = trimesh.Trimesh(initial.vertices.copy(), initial.faces, process=False)
    trimesh.smoothing.filter_laplacian(smoothed, iterations=3, volume_constraint=False)
    smoothed.export(roi / "roi_smooth.obj")
    (roi / "roi_vmask.json").write_text(
        json.dumps(([True] * len(obs.vertices)) + ([False] * len(new)))
    )
    np.savez(
        root / "heldout.npz",
        triangles=truth.triangles[hidden],
        observedFaces=len(obs.faces),
        observedVertices=len(obs.vertices),
    )
    print(
        "initial mesh sha256",
        hashlib.sha256((roi / "roi_initial.obj").read_bytes()).hexdigest(),
    )


def score(root, result):
    truth = np.load(root / "heldout.npz")
    triangles = truth["triangles"]
    hidden = trimesh.Trimesh(
        triangles.reshape(-1, 3),
        np.arange(triangles.size // 3).reshape(-1, 3),
        process=False,
    )
    base = trimesh.load(root / "roi/roi_initial.obj", process=False)
    report = {}
    for name, mesh in [("PMP", base), ("SeMIGCN", trimesh.load(result, process=False))]:
        if not np.array_equal(mesh.faces, base.faces) or not np.all(
            np.isfinite(mesh.vertices)
        ):
            raise ValueError("Invalid predicted mesh")
        patch = trimesh.Trimesh(
            mesh.vertices, mesh.faces[int(truth["observedFaces"]) :], process=False
        )
        rng = np.random.default_rng(4110)
        p95 = [
            float(np.percentile(surface_distance(sample_surface(a, 4096, rng), b), 95))
            for a, b in [(patch, hidden), (hidden, patch)]
        ]
        n = int(truth["observedVertices"])
        report[name] = {
            "p95MmBothDirections": p95,
            "observedMaxDisplacementMm": float(
                np.linalg.norm(mesh.vertices[:n] - base.vertices[:n], axis=1).max()
            ),
        }
    (root / "evaluation.json").write_text(json.dumps(report, indent=2))
    print(report)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory", type=Path)
    p.add_argument("--prediction", type=Path)
    a = p.parse_args()
    if a.prediction:
        score(a.directory, a.prediction)
    else:
        prepare(a.directory)
