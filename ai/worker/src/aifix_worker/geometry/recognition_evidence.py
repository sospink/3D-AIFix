"""Observation-only geometry for boundary classification on original resolution."""

import numpy as np


def measure_boundaries(mesh, loops, dimensions):
    if not loops:
        return {}
    # One pass across all faces, even if the mesh has many distinct openings.
    tags = np.full(len(mesh.vertices), -1, dtype=np.int32)
    for index, loop in enumerate(loops):
        tags[loop] = index
    rows = [[] for _ in loops]
    for start in range(0, len(mesh.faces), 65536):
        tagged = tags[mesh.faces[start : start + 65536]]
        face, corner = np.nonzero(tagged >= 0)
        if not len(face):
            continue
        labels = tagged[face, corner]
        order = np.argsort(labels, kind="stable")
        groups, offsets = np.unique(labels[order], return_index=True)
        for group, ids in zip(groups, np.split(face[order], offsets[1:])):
            rows[group].append(start + np.unique(ids))
    results = {}
    for i, loop in enumerate(loops):
        if len(loop) < 3:
            continue
        points = mesh.vertices[loop]
        centered = points - points.mean(axis=0)
        _, _, axes = np.linalg.svd(centered, full_matrices=False)
        xy = centered @ axes[:2].T
        diameter = float(np.linalg.norm(np.ptp(points, axis=0)))
        edges = np.linalg.norm(points - np.roll(points, -1, axis=0), axis=1)
        projected_edges = np.linalg.norm(xy - np.roll(xy, -1, axis=0), axis=1)
        area = 0.5 * abs(
            np.dot(xy[:, 0], np.roll(xy[:, 1], -1)) - np.dot(xy[:, 1], np.roll(xy[:, 0], -1))
        )
        ids = np.concatenate(rows[i])
        a, b, c = mesh.vertices[mesh.faces[ids]].transpose(1, 0, 2)
        normals = np.cross(b - a, c - a)
        norm = np.linalg.norm(normals, axis=1)
        valid = norm > 1e-12
        angle = np.degrees(
            np.arccos(np.clip(np.abs(normals[valid] @ axes[-1]) / norm[valid], 0, 1))
        )
        results[i] = {
            "diameterMm": diameter,
            "relativeDiameter": diameter / max(np.linalg.norm(dimensions), 1e-12),
            "planarityRatio": float(np.max(np.abs(centered @ axes[-1])) / max(diameter, 1e-12)),
            "projectedCircularity": float(
                np.clip(4 * np.pi * area / max(projected_edges.sum() ** 2, 1e-24), 0, 1)
            ),
            "edgeLengthCv": float(np.std(edges) / max(edges.mean(), 1e-12)),
            "neighborFaceCount": len(ids),
            "neighborhoodDihedralP95Deg": float(np.quantile(angle, 0.95)) if len(angle) else None,
        }
    return results
