"""Select one complete observed counterpart by a user-confirmed surface seed."""

import hashlib

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from trimesh.triangles import closest_point


def select_donor(mesh, region, normal, offset):
    if (
        not isinstance(region, dict)
        or set(region) != {"centerMm", "radiusMm", "source"}
        or region["source"] not in ("user_confirmed", "measured_candidate")
    ):
        raise ValueError("INVALID_DONOR_REGION")
    point, radius = region["centerMm"], region["radiusMm"]
    if (
        not isinstance(point, list)
        or len(point) != 3
        or any(type(x) not in (int, float) or not np.isfinite(x) or abs(x) > 1e6 for x in point)
        or type(radius) not in (int, float)
        or not np.isfinite(radius)
        or not 0.01 <= radius <= 1000
    ):
        raise ValueError("INVALID_DONOR_REGION")
    point = np.asarray(point, dtype=float)
    if point @ normal >= offset:
        raise ValueError("DONOR_REGION_MUST_BE_ON_OBSERVED_SIDE")
    query = point - 2 * (point @ normal - offset) * normal
    tri = mesh.vertices[mesh.faces]
    near = np.flatnonzero(
        np.all(tri.max(axis=1) >= query - radius, axis=1)
        & np.all(tri.min(axis=1) <= query + radius, axis=1)
    )
    if not len(near):
        raise ValueError("DONOR_REGION_MISSES_OBSERVED_COMPONENT")
    distances = np.linalg.norm(
        closest_point(tri[near], np.broadcast_to(query, (len(near), 3))) - query, axis=1
    )
    near = near[distances <= radius]
    if not len(near):
        raise ValueError("DONOR_REGION_MISSES_OBSERVED_COMPONENT")
    a, b, c = mesh.faces.T
    graph = csr_matrix(
        (np.ones(3 * len(a), dtype=bool), (np.r_[a, b, c], np.r_[b, c, a])),
        shape=(len(mesh.vertices), len(mesh.vertices)),
    )
    _, labels = connected_components(graph, directed=False)
    labels = labels[a]
    selected = np.unique(labels[near])
    if len(selected) != 1:
        raise ValueError("DONOR_REGION_AMBIGUOUS_COMPONENTS")
    mask = labels == selected[0]
    result = mesh.subset(mask)
    digest = hashlib.sha256(result.vertices[result.faces].astype("<f8").tobytes()).hexdigest()
    return (
        result,
        int((~mask).sum()),
        {
            "selection": region,
            "scope": "CONNECTED_COMPONENT_OF_OBSERVED_COUNTERPART_AFTER_CUT",
            "selectionHitFaceCount": len(near),
            "nearestSurfaceMm": float(distances.min()),
            "selectedClippedFaceCount": len(result.faces),
            "selectedReflectedGeometrySha256": digest,
        },
    )
