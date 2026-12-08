"""Delete provably zero-area, repeated-index triangles from otherwise closed surfaces."""

import numpy as np

from .mesh_core import Mesh

METHOD = "topology_cleanup_v1"
MAX_RECORDED_REMOVALS = 4096


def repeated_corner_mask(mesh):
    a, b, c = mesh.faces.T
    return (a == b) | (b == c) | (a == c)


def retained_mesh(mesh, mask):
    return Mesh(
        mesh.vertices, mesh.faces[~mask], mesh.appearance.subset(~mask) if mesh.appearance else None
    )


def clean_topology(stats):
    return (
        stats["faceCount"] > 0
        and stats["boundaryEdgeCount"] == 0
        and stats["nonManifoldEdgeCount"] == 0
        and stats["degenerateFaceCount"] == 0
        and stats["consistentWinding"]
        and stats["watertight"]
    )


def eligibility(mesh, before, input_quality, summarize):
    mask = repeated_corner_mask(mesh)
    count = int(mask.sum())
    value = {
        "eligible": False,
        "removableFaceCount": count,
        "scope": "ZERO_AREA_REPEATED_INDEX_TRIANGLES",
        "requiresHumanConfirmation": True,
    }
    if (
        not 0 < count <= MAX_RECORDED_REMOVALS
        or count >= len(mesh.faces)
        or count != before["degenerateFaceCount"]
    ):
        return value
    if input_quality["duplicateFaceCount"]:
        return value
    stats = summarize(retained_mesh(mesh, mask))
    value.update(eligible=clean_topology(stats), predictedTopology=stats)
    return value


def check_export(candidate, exported):
    # Vertex indices can be remapped at glTF material or UV seams. Compare actual
    # oriented face coordinates against precisely the serialized float32 values.
    if len(candidate.faces) != len(exported.faces):
        return False
    for start in range(0, len(candidate.faces), 8192):
        sl = slice(start, start + 8192)
        expected = (candidate.vertices[candidate.faces[sl]] * 0.001).astype("<f4").astype(
            np.float64
        ) * 1000
        if not np.array_equal(expected, exported.vertices[exported.faces[sl]]):
            return False
    return True


def execute(mesh, before, payload, output_dir, summarize, reload_glb, version):
    import json
    from .quality import mesh_input_quality

    params = payload.get("parameters")
    if (
        not isinstance(params, dict)
        or set(params) != {"removeDegenerateFaces"}
        or params["removeDegenerateFaces"] is not True
        or (payload.get("selectionContext") or {}).get("selections")
    ):
        raise ValueError("TOPOLOGY_CLEANUP_SCOPE_INVALID")
    if not before.get("topologyCleanup", {}).get("eligible"):
        raise ValueError("TOPOLOGY_CLEANUP_INELIGIBLE")
    mask = repeated_corner_mask(mesh)
    removed_ids = np.flatnonzero(mask)
    candidate = retained_mesh(mesh, mask)
    after = summarize(candidate)
    output_quality = mesh_input_quality(candidate)
    retained = np.array_equal(candidate.faces, mesh.faces[~mask])
    vertices = np.array_equal(candidate.vertices, mesh.vertices)
    if not (
        retained and vertices and clean_topology(after) and not output_quality["duplicateFaceCount"]
    ):
        raise ValueError("TOPOLOGY_CLEANUP_VERIFICATION_FAILED")
    output_dir.mkdir(parents=True, exist_ok=True)
    files = {
        role: output_dir / name
        for role, name in (
            ("candidate", "candidate.obj"),
            ("preview", "candidate.glb"),
            ("report", "quality.json"),
        )
    }
    if len(candidate.faces) > 1_000_000:
        files["candidate"] = files["preview"]
    else:
        candidate.write_obj(files["candidate"])
    candidate.write_glb(files["preview"], geometry_only=candidate.appearance is None and len(candidate.faces) > 1_000_000)
    exported, _ = reload_glb(files["preview"].read_bytes(), "glb", "m", "Y")
    exported_stats = summarize(exported)
    if not (clean_topology(exported_stats) and check_export(candidate, exported)):
        raise ValueError("TOPOLOGY_CLEANUP_EXPORT_VERIFICATION_FAILED")
    cleanup = {
        "removedFaceCount": len(removed_ids),
        "allVerticesPreserved": vertices,
        "retainedFacesPreserved": retained,
        "checksPassed": True,
        "removedFaceIndices": removed_ids.tolist(),
        "indexBase": 0,
    }
    quality = {
        "kind": "MESH_QUALITY",
        "schemaVersion": 1,
        "assetVersionId": payload["assetVersionId"],
        "algorithmVersion": version,
        "strategy": METHOD,
        "before": {key: before[key] for key in after},
        "after": after,
        "topologyCleanup": cleanup,
        "inputQuality": before["inputQuality"],
        "outputQuality": output_quality,
        "observedVerticesMaxDeltaMm": 0.0,
        "observedFacesPreserved": False,
        "patchFaceCount": 0,
        "checksPassed": True,
        "hasGroundTruth": False,
        "shapeAccuracy": "NOT_EVALUATED",
        "requiresHumanReview": True,
        "exportRoundtrip": {
            "checksPassed": True,
            "topology": exported_stats,
            "orientedFaceCoordinatesVerified": True,
        },
        "checks": [
            {
                "id": "zero_area_face_cleanup",
                "status": "PASS",
                "value": len(removed_ids),
                "message": "仅剔除含重复索引的零面积面，保留有效面的坐标、索引与绕序。",
            },
            {
                "id": "closed_manifold_export",
                "status": "PASS",
                "message": "导出GLB逐面坐标复核通过，闭合边拓扑且绕序一致。",
            },
        ],
    }
    files["report"].write_text(json.dumps(quality, ensure_ascii=False, indent=2))
    return quality, files
