"""Blind local PMP trial on an independent real scan. Use GLB (metres) as input."""

import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
import trimesh
from scipy import sparse
from evaluate_withheld_patch import sample_surface, surface_distance
from aifix_worker.geometry.mesh_core import Mesh, boundary_loops
from aifix_worker.geometry.multi_boundary import _collar, _fill_one
from aifix_worker.geometry.patch_quality import local_patch_quality


def run(path, folder):
    folder.mkdir(parents=True, exist_ok=True)
    model = trimesh.load(path, force="mesh", process=True)
    vertices = np.asarray(model.vertices) * 1000
    faces = model.faces
    centers = vertices[faces].mean(axis=1)
    normals = model.face_normals
    # Fix the locations before extracting or scoring any repairs.
    order = np.argsort(centers[:, 1])
    seeds = order[(len(order) * np.array([0.1, 0.35, 0.65, 0.90])).astype(int)]
    adjacency = model.face_adjacency
    graph = sparse.csr_matrix(
        (np.ones(len(adjacency)), adjacency.T), shape=(len(faces), len(faces))
    )
    graph = graph + graph.T
    results = []
    for seed in seeds:
        edges = sparse.csgraph.breadth_first_order(
            graph, int(seed), directed=False, return_predecessors=False
        )
        hidden = edges[:80]
        keep = np.ones(len(faces), bool)
        keep[hidden] = False
        tri = faces[hidden]
        damaged = Mesh(vertices, faces[keep])
        record = {"seedFace": int(seed), "withheldFaces": len(hidden)}
        results.append(record)
        try:
            expected_ring = boundary_loops(Mesh(vertices, tri))
            if len(expected_ring) != 1:
                raise ValueError("HOLDOUT_NOT_DISK")
            # Map the frozen test location to its measured boundary; geometry supplied to the solver is damaged only.
            rings = [
                r for r in boundary_loops(damaged) if set(r) == set(expected_ring[0])
            ]
            if len(rings) != 1:
                raise ValueError("HOLDOUT_TOUCHES_NATURAL_OPENING")
            extra, patch = _fill_one(
                damaged, _collar(damaged, rings[0]), len(vertices), True
            )
            output = Mesh(
                np.vstack((vertices, extra)), np.vstack((damaged.faces, patch))
            )
            patchmesh = trimesh.Trimesh(output.vertices, patch, process=False)
            frozen = patchmesh.export(file_type="obj").encode()
            (folder / f"{seed}.obj").write_bytes(frozen)
            record["patchSHA256"] = hashlib.sha256(frozen).hexdigest()
            record["observedMaxDisplacementMm"] = float(
                np.abs(output.vertices[: len(vertices)] - vertices).max()
            )
            reference = trimesh.Trimesh(vertices, tri, process=False)
            rng = np.random.default_rng(312)
            record["p95MmBothDirections"] = [
                float(
                    np.percentile(surface_distance(sample_surface(a, 4096, rng), b), 95)
                )
                for a, b in ((patchmesh, reference), (reference, patchmesh))
            ]
            local = local_patch_quality(damaged, output)
            record["seamNormalP95Degrees"] = local["seam"]["normalAngleDegrees"]["p95"]
            record["intersectionStatus"] = local["localIntersection"]["status"]
            record["referenceNormalSpreadDegrees"] = float(
                np.median(
                    np.degrees(np.arccos((normals[hidden] @ normals[seed]).clip(-1, 1)))
                )
            )
        except ValueError as exc:
            record["rejected"] = str(exc)
    (folder / "result.json").write_text(
        json.dumps(
            {"file": path.name, "inputFaces": len(faces), "regions": results}, indent=2
        )
    )
    print(results)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path)
    p.add_argument("output", type=Path)
    a = p.parse_args()
    run(a.source, a.output)
