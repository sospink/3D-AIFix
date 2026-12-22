"""Bounded, explicitly selected multi-loop infill based only on the damaged input."""

from importlib.util import find_spec
from io import StringIO
import os
from pathlib import Path
import subprocess
import sys
import numpy as np

from .mesh_core import Mesh, boundary_loops
from .topology_cleanup import repeated_corner_mask, retained_mesh, MAX_RECORDED_REMOVALS

METHOD = "multi_boundary_patch_v1"
MAX_LOOPS, MAX_RING, MAX_COLLAR = 8, 512, 30_000
# Single holes below the existing local surface fit limit use the established methods.
SINGLE_HOLE_MIN_FACES = 500_001
PMP_REVISION = "1c0820b19bfbd6eb1e92859f5194e477e044c848"


def native_helper():
    path = Path(sys.executable).parent / "aifix-pmp-fill"
    return path if path.is_file() and os.access(path, os.X_OK) else None


def prepare(mesh, stats, input_quality, summarize):
    mask = repeated_corner_mask(mesh)
    count = int(mask.sum())
    if (
        not stats["boundaryEdgeCount"]
        or input_quality["duplicateFaceCount"]
        or stats["degenerateFaceCount"] != count
        or count > MAX_RECORDED_REMOVALS
        or mesh.appearance
        and (mesh.appearance.has_textures or len(np.unique(mesh.appearance.material_ids)) != 1)
        or native_helper() is None
        or find_spec("scipy") is None
    ):
        return None
    clean = retained_mesh(mesh, mask) if count else mesh
    checked = summarize(clean) if count else stats
    if (
        checked["nonManifoldEdgeCount"]
        or not checked["consistentWinding"]
        or checked["degenerateFaceCount"]
        or not 3 <= checked["boundaryEdgeCount"] <= MAX_RING * MAX_LOOPS
    ):
        return None
    try:
        loops = boundary_loops(clean)
    except ValueError:
        return None
    if not 1 <= len(loops) <= MAX_LOOPS or any(not 3 <= len(x) <= MAX_RING for x in loops):
        return None
    if len(loops) == 1 and len(mesh.faces) < SINGLE_HOLE_MIN_FACES:
        return None
    return clean, loops, mask


def _collar(clean, loop):
    from .spatial_index import overlapping_faces

    points = clean.vertices[loop]
    edges = np.linalg.norm(points - np.roll(points, -1, axis=0), axis=1)
    step = float(np.median(edges))
    if step <= 1e-8 or not np.isfinite(step):
        raise ValueError("MULTI_BOUNDARY_EDGE_SCALE_INVALID")
    # Restrict the native triangulation/fairing solve to a collar. Independently check
    # every added triangle against the original mesh and the other patches afterwards.
    margin = 2.5 * step
    ids = overlapping_faces(clean, points.min(axis=0) - margin, points.max(axis=0) + margin)
    # Clip to two topological rings. This includes the entire incident fan of
    # every hole vertex even when a disconnected component occupies the same box.
    local_faces = clean.faces[ids]
    near = np.unique(local_faces[np.isin(local_faces, loop).any(axis=1)])
    ids = ids[np.isin(local_faces, near).any(axis=1)]
    if not len(ids) or len(ids) > MAX_COLLAR:
        raise ValueError("MULTI_BOUNDARY_COLLAR_BUDGET")
    used, inv = np.unique(clean.faces[ids], return_inverse=True)
    return used, inv.reshape(-1, 3), np.searchsorted(used, loop)


def _fill_one(clean, collar, offset, refine):
    used, faces, ring = collar
    data = StringIO()
    data.write(f"{len(used)} {len(faces)} {len(ring)} {int(refine)}\n")
    np.savetxt(data, clean.vertices[used], fmt="%.17g")
    np.savetxt(data, faces, fmt="%d")
    np.savetxt(data, ring[None], fmt="%d")
    helper = native_helper()
    if helper is None:
        raise ValueError("MULTI_BOUNDARY_PMP_NOT_CONFIGURED")
    try:
        proc = subprocess.run(
            [helper], input=data.getvalue(), text=True, capture_output=True, timeout=60, check=True
        )
    except (subprocess.SubprocessError, OSError) as exc:
        raise ValueError("MULTI_BOUNDARY_PMP_FAILED") from exc
    lines = proc.stdout.splitlines()
    nv, nf = map(int, lines[0].split())
    if not (0 <= nv <= 7500 and 1 <= nf <= 15512 and len(lines) == 1 + nv + nf):
        raise ValueError("MULTI_BOUNDARY_NATIVE_RESULT_INVALID")
    new = np.fromstring(" ".join(lines[1 : 1 + nv]), sep=" ").reshape(nv, 3)
    added = np.fromstring(" ".join(lines[1 + nv :]), sep=" ", dtype=np.int64).reshape(nf, 3)
    if not np.isfinite(new).all() or added.min() < 0 or added.max() >= len(used) + nv:
        raise ValueError("MULTI_BOUNDARY_NATIVE_RESULT_INVALID")
    existing = added[added < len(used)]
    if not np.all(np.isin(existing, ring)):
        raise ValueError("MULTI_BOUNDARY_PATCH_ESCAPED_LOOP")
    return new, np.r_[used, np.arange(offset, offset + nv)][added]


def build(mesh, before, payload, *, progress=None):
    params = payload.get("parameters")
    contract = before.get("multiBoundaryPatch", {})
    if (
        not contract.get("eligible")
        or not isinstance(params, dict)
        or set(params) != {"removeDegenerateFaces", "boundaryLoopIds"}
        or params["removeDegenerateFaces"] is not True
        or not isinstance(params["boundaryLoopIds"], list)
        or not all(isinstance(i, str) for i in params["boundaryLoopIds"])
    ):
        raise ValueError("MULTI_BOUNDARY_INVALID_PARAMETERS")
    ids = contract["boundaryLoopIds"]
    supplied = params["boundaryLoopIds"]
    if not supplied or len(supplied) != len(set(supplied)) or not set(supplied) <= set(ids):
        raise ValueError("MULTI_BOUNDARY_INVALID_PARAMETERS")
    selection = (payload.get("selectionContext") or {}).get("selections", [])
    roles = {s["boundaryLoopId"]: s["role"] for s in selection}
    if (
        set(roles) != set(ids)
        or len(roles) != len(selection)
        or any(roles[i] != ("REPAIR" if i in supplied else "OPENING") for i in ids)
    ):
        raise ValueError("MULTI_BOUNDARY_ALL_LOOPS_MUST_BE_SAVED")
    mask = repeated_corner_mask(mesh)
    clean = retained_mesh(mesh, mask) if mask.any() else mesh
    current = clean
    pieces = []
    openings = {}
    if progress:
        progress("PATCHING", 0)
    for loop_id, loop in zip(ids, boundary_loops(clean), strict=True):
        from .patch_quality import local_patch_quality

        if loop_id not in supplied:
            openings[loop_id] = loop.tolist()
            continue
        collar = _collar(clean, loop)
        # The dynamic triangulation uses a distinguished starting halfedge.
        # The opposite starting vertex gives a second tessellation of the same directed rim.
        attempts = []
        for rotation, refine in ((0, True), (len(loop) // 2, True), (0, False)):
            rotated = collar[:2] + (np.roll(collar[2], rotation),)
            new, patch = _fill_one(clean, rotated, len(current.vertices), refine)
            trial = Mesh(np.vstack([current.vertices, new]), np.vstack([current.faces, patch]))
            verification = local_patch_quality(current, trial)
            intersections = verification["localIntersection"]
            attempts.append(
                {
                    "ringRotation": rotation,
                    "refine": refine,
                    "status": intersections["status"],
                    "intersectionCount": intersections["intersectionCount"],
                }
            )
            if intersections["status"] == "PASS":
                break
        else:
            raise ValueError("MULTI_BOUNDARY_PATCH_INTERSECTION_OR_BUDGET")
        current = trial
        pieces.append(
            {
                "boundaryLoopId": loop_id,
                "boundaryEdges": len(loop),
                "addedVertices": len(new),
                "addedFaces": len(patch),
                "collarFaces": len(collar[1]),
                "method": "PMP_TRIANGULATE_REFINE_FAIR" if refine else "PMP_TRIANGULATE",
                "attempts": attempts,
                "localPatchQuality": verification,
            }
        )
        if progress:
            progress("PATCHING", len(pieces))
    candidate = current
    detail = {
        "closedBoundaryLoopIds": [i for i in ids if i in supplied],
        "preservedOpeningIds": list(openings),
        "preservedOpeningVertexIndices": openings,
        "removedDegenerateFaceCount": int(mask.sum()),
        "perLoop": pieces,
        "usesGroundTruth": False,
        "shapeAccuracy": "NOT_EVALUATED",
        "method": "PMP_LOCAL_HOLE_FILLING",
        "pmpRevision": PMP_REVISION,
    }
    return clean, candidate, detail


def _opening_topology(source, candidate, stats, openings, exported=False):
    if (
        stats["nonManifoldEdgeCount"]
        or stats["degenerateFaceCount"]
        or not stats["consistentWinding"]
        or stats["boundaryEdgeCount"] != sum(map(len, openings.values()))
        or stats["watertight"] != (not openings)
    ):
        return False
    if not openings:
        return True
    actual = boundary_loops(candidate)

    def directed_edges(rings):
        return {(a, b) for ring in rings for a, b in zip(ring, ring[1:] + ring[:1])}

    if not exported:
        return directed_edges(openings.values()) == directed_edges(
            [ring.tolist() for ring in actual]
        )
    # Serialized positions can be remapped on read. Match every directed edge
    # in the same metre float32 -> millimetre float64 convention as check_export.
    expected = [
        [tuple(p) for p in (source.vertices[ring] * 0.001).astype("<f4").astype(float) * 1000]
        for ring in openings.values()
    ]
    found = [[tuple(p) for p in candidate.vertices[ring]] for ring in actual]
    return directed_edges(expected) == directed_edges(found)


def verify_patch_intersections(clean, candidate, per_loop):
    """Each patch versus all preceding geometry, including prior patches in intersecting AABBs."""
    from .patch_quality import local_patch_quality

    reports = []
    count = len(clean.faces)
    for piece in per_loop:
        end = count + piece["addedFaces"]
        scope = Mesh(candidate.vertices, candidate.faces[:count])
        checked = local_patch_quality(scope, Mesh(candidate.vertices, candidate.faces[:end]))
        if checked["localIntersection"]["status"] != "PASS":
            raise ValueError(
                "MULTI_BOUNDARY_LOCAL_INTERSECTION_" + checked["localIntersection"]["status"]
            )
        reports.append({"boundaryLoopId": piece["boundaryLoopId"], **checked})
        count = end
    if count != len(candidate.faces):
        raise ValueError("MULTI_BOUNDARY_RANGE_MISMATCH")
    return {
        "localIntersection": {
            "status": "PASS",
            "allEligiblePairsChecked": True,
            "intersectionCount": 0,
            "testedPairCount": sum(r["localIntersection"]["testedPairCount"] for r in reports),
            "globalSelfIntersectionEvaluated": False,
            "scope": "PER_LOOP_ADDED_VS_ORIGINAL_AND_PRIOR_PATCHES",
        },
        "perLoop": reports,
    }


def execute(mesh, before, payload, folder, summarize, load_mesh, version, *, progress=None):
    import json
    from .topology_cleanup import check_export
    from .quality import mesh_input_quality
    from .preview_lod import LOD_THRESHOLD, add_preview
    from ..model_limits import MAX_CANDIDATE_FACES, MAX_DENSE_VERTICES

    clean, candidate, fit = build(mesh, before, payload, progress=progress)
    count = len(fit["closedBoundaryLoopIds"])
    if progress:
        progress("CHECKING", count)
    added = len(candidate.faces) - len(clean.faces)
    if (
        len(candidate.faces) > MAX_CANDIDATE_FACES
        or len(candidate.vertices) > MAX_DENSE_VERTICES
        or added <= 0
    ):
        raise ValueError("MULTI_BOUNDARY_CANDIDATE_LIMIT")
    after = summarize(candidate)
    out_quality = mesh_input_quality(candidate)
    if (
        not _opening_topology(clean, candidate, after, fit["preservedOpeningVertexIndices"])
        or out_quality["duplicateFaceCount"]
        or not np.array_equal(candidate.vertices[: len(mesh.vertices)], mesh.vertices)
        or not np.array_equal(candidate.faces[: len(clean.faces)], clean.faces)
    ):
        raise ValueError("MULTI_BOUNDARY_VERIFICATION_FAILED")
    local = verify_patch_intersections(clean, candidate, fit["perLoop"])
    fit.update(checksPassed=True, retainedFacesPreserved=True, allVerticesPreserved=True)
    if clean.appearance:
        a = clean.appearance
        candidate.appearance = a.with_faces(
            np.concatenate([a.face_uv, np.zeros((added, 3, 2))]),
            np.r_[a.material_ids, np.full(added, a.material_ids[0])],
        )
    folder.mkdir(parents=True, exist_ok=True)
    if progress:
        progress("EXPORTING", count)
    files = {
        key: folder / name
        for key, name in [
            ("candidate", "candidate.obj"),
            ("preview", "candidate.glb"),
            ("patch", "patch.obj"),
            ("report", "quality.json"),
        ]
    }
    if len(candidate.faces) > LOD_THRESHOLD:
        files["candidate"] = files["preview"]
        candidate.write_glb(files["candidate"], geometry_only=True)
    else:
        candidate.write_obj(files["candidate"])
        candidate.write_glb(files["preview"], len(clean.faces))
    if progress:
        progress("VERIFYING", count)
    exported, _ = load_mesh(files["preview"].read_bytes(), "glb", "m", "Y")
    ext_topology = summarize(exported)
    if not _opening_topology(
        clean, exported, ext_topology, fit["preservedOpeningVertexIndices"], exported=True
    ) or not check_export(candidate, exported):
        raise ValueError("MULTI_BOUNDARY_EXPORT_TOPOLOGY_FAILED")
    ext_quality = verify_patch_intersections(clean, exported, fit["perLoop"])
    Mesh(candidate.vertices, candidate.faces[len(clean.faces) :]).subset(
        np.ones(added, dtype=bool)
    ).write_obj(files["patch"])
    quality = {
        "kind": "MESH_QUALITY",
        "schemaVersion": 1,
        "strategy": METHOD,
        "algorithmVersion": version,
        "assetVersionId": payload["assetVersionId"],
        "before": {k: before[k] for k in after},
        "after": after,
        "patchFaceCount": added,
        "observedFacesPreserved": fit["removedDegenerateFaceCount"] == 0,
        "observedVerticesMaxDeltaMm": 0.0,
        "checksPassed": True,
        "requiresHumanReview": True,
        "hasGroundTruth": False,
        "usesGroundTruth": False,
        "usesGPU": False,
        "shapeAccuracy": "NOT_EVALUATED",
        "multiBoundaryPatch": fit,
        "inputQuality": before["inputQuality"],
        "outputQuality": out_quality,
        "localPatchQuality": local,
        "exportRoundtrip": {
            "checksPassed": True,
            "topology": ext_topology,
            "orientedFaceCoordinatesVerified": True,
            "localPatchQuality": ext_quality,
        },
        "checks": [
            {"id": "retained_faces", "status": "PASS", "message": "原顶点及有效观测面保持不动。"},
            {
                "id": "confirmed_loops_closed",
                "status": "PASS",
                "message": "指定修复边界已闭合，功能开口经有向边核对，新增补片逐孔通过交叉和导出复查。",
            },
            {
                "id": "missing_surface_accuracy",
                "status": "NOT_EVALUATED",
                "message": "缺失表面原貌误差需要独立完整参考模型。",
            },
        ],
    }
    files["report"].write_text(json.dumps(quality, ensure_ascii=False, indent=2))
    return quality, add_preview(files, "candidate", len(candidate.faces))
