"""Conservative two-level triangle AABB query covering every source face."""

import numpy as np


class FaceBoundsIndex:
    block_size = 2048

    def __init__(self, mesh):
        self.mesh = mesh
        block_count = (len(mesh.faces) + self.block_size - 1) // self.block_size
        self.lower = np.empty((block_count, 3))
        self.upper = np.empty_like(self.lower)
        for block in range(block_count):
            start = block * self.block_size
            triangles = mesh.vertices[mesh.faces[start : start + self.block_size]]
            self.lower[block] = triangles.min(axis=(0, 1))
            self.upper[block] = triangles.max(axis=(0, 1))

    def query(self, lower, upper):
        blocks = np.flatnonzero(
            np.all(self.lower <= upper, axis=1) & np.all(self.upper >= lower, axis=1)
        )
        matches = []
        for block in blocks:
            start = block * self.block_size
            triangles = self.mesh.vertices[self.mesh.faces[start : start + self.block_size]]
            hits = np.all(triangles.max(axis=1) >= lower, axis=1) & np.all(
                triangles.min(axis=1) <= upper, axis=1
            )
            matches.append(start + np.flatnonzero(hits))
        return np.concatenate(matches) if matches else np.empty(0, dtype=np.int64)


def overlapping_faces(mesh, lower, upper):
    return FaceBoundsIndex(mesh).query(lower, upper)
