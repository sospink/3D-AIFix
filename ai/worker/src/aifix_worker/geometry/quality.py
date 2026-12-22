"""Measured mesh structure and sampling; never a scan-accuracy estimate."""
import numpy as np

from .mesh_core import Mesh


def distribution(values):
    values = np.asarray(values, dtype=float)
    if not values.size:
        return {name: None for name in ("min", "p05", "median", "p95", "max", "mean")}
    percentiles = np.quantile(values, [0, .05, .5, .95, 1])
    return dict(zip(("min", "p05", "median", "p95", "max"),
                    (float(value) for value in percentiles))) | {"mean": float(values.mean())}


def mesh_input_quality(mesh: Mesh):
    """Count triangles under cyclic orientation and reversed orientation separately.

    duplicateFaceCount counts all surplus faces irrespective of direction.
    sameWindingDuplicateFaceCount counts surplus cyclically equivalent faces.
    opposedWindingDuplicateFaceGroupCount counts unordered triangles represented
    in both directions, not all pair combinations (which can be quadratic).
    """
    if len(mesh.faces) > 200_000:
        from .dense_geometry import quality_stats
        return quality_stats(mesh)
    faces = mesh.faces
    undirected = np.sort(faces, axis=1)
    _, triangle_groups = np.unique(undirected, axis=0, return_inverse=True)
    oriented = faces.copy()
    # Lexicographic cyclic canonicalization also handles repeated-index faces,
    # which are independently diagnosed as degenerate.
    for shift in (1, 2):
        rotated = np.roll(faces, -shift, axis=1)
        equal_first = rotated[:, 0] == oriented[:, 0]
        smaller = (rotated[:, 0] < oriented[:, 0]) | (
            equal_first & (rotated[:, 1] < oriented[:, 1])) | (
            equal_first & (rotated[:, 1] == oriented[:, 1])
            & (rotated[:, 2] < oriented[:, 2]))
        oriented[smaller] = rotated[smaller]
    _, oriented_first = np.unique(oriented, axis=0, return_index=True)
    # For a nondegenerate triangle there are only two cyclic orientations.
    represented = np.bincount(triangle_groups[oriented_first])
    unique_edges = np.unique(np.sort(
        faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2), axis=1), axis=0)
    lengths = np.linalg.norm(
        mesh.vertices[unique_edges[:, 1]] - mesh.vertices[unique_edges[:, 0]], axis=1)
    referenced = len(np.unique(faces))
    return {
        "referencedVertexCount": referenced,
        "unusedVertexCount": len(mesh.vertices) - referenced,
        "duplicateFaceCount": len(faces) - int(triangle_groups.max()) - 1,
        "sameWindingDuplicateFaceCount": len(faces) - len(oriented_first),
        "opposedWindingDuplicateFaceGroupCount": int(np.count_nonzero(represented > 1)),
        "uniqueEdgeCount": len(unique_edges),
        "edgeLengthMm": distribution(lengths),
        "triangleAreaMm2": distribution(mesh.triangle_areas()),
        "measurementScope": "INPUT_MESH_STRUCTURE_AND_SAMPLING",
        "scanAccuracyEvaluated": False,
        "scanNoiseEvaluated": False,
    }


def boundary_sampling(points):
    lengths = np.linalg.norm(points - np.roll(points, -1, axis=0), axis=1)
    return {"edgeCount": len(points), "edgeLengthMm": distribution(lengths),
            "measurementScope": "OBSERVED_BOUNDARY_SAMPLING"}
