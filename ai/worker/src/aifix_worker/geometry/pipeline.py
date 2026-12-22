"""Validated format ingestion, measured analysis and immutable candidate generation."""
from dataclasses import dataclass
import hashlib
import io
from importlib.util import find_spec
import json
from pathlib import Path
import struct
import time
import numpy as np
import trimesh
from .mesh_core import Mesh, boundary_loops, topology
from .repair import boundary_method_eligibility, mirror_surface, patch_surface
from .context import validate_repair_selection
from .ply import load_ply
from .quality import boundary_sampling, mesh_input_quality
from .appearance import load_textured_glb
from .appearance_repair import transfer_appearance
from .obj_bundle import load_obj_bundle
from .preprocessing import preprocess
from .patch_quality import local_patch_quality
from . import multi_boundary, topology_cleanup
from .binary_stl import binary_face_count, decode_binary_stl

from ..model_limits import MAX_CANDIDATE_FACES, MAX_DENSE_VERTICES, MAX_GENERATED_BYTES, source_byte_limit
MAX_FACES = 500_000
MAX_GLB_FACES = 5_000_000
MAX_BINARY_STL_FACES = 5_000_000
MAX_VERTICES = 1_000_000
ALGORITHM_VERSION = "reform-cpu-geometry-1.9"
STRATEGIES = ("planar_patch_v1", "cylindrical_patch_v1", "mirror_patch_v1",
              "radial_shell_patch_v1", "freeform_patch_v1", "local_symmetry_patch_v1",
              topology_cleanup.METHOD, multi_boundary.METHOD)


@dataclass
class Output:
    result: dict
    files: dict[str, Path]


def _validate_glb(raw, face_limit=MAX_GLB_FACES):
    if len(raw) < 20 or struct.unpack_from("<III", raw)[:2] != (0x46546C67, 2):
        raise ValueError("INVALID_GLB")
    if struct.unpack_from("<I", raw, 8)[0] != len(raw):
        raise ValueError("INVALID_GLB_LENGTH")
    length, kind = struct.unpack_from("<II", raw, 12)
    if kind != 0x4E4F534A or length > len(raw) - 20:
        raise ValueError("INVALID_GLB_JSON")
    document = json.loads(raw[20:20 + length])
    if document.get("extensionsRequired"):
        raise ValueError("COMPRESSED_OR_REQUIRED_GLB_EXTENSION_UNSUPPORTED")
    for accessor in document.get("accessors", []):
        count = accessor.get("count", 0)
        limit = face_limit * 3 if accessor.get("type") == "SCALAR" else MAX_DENSE_VERTICES
        if not isinstance(count, int) or count < 0 or count > limit:
            raise ValueError("GLB_ACCESSOR_COMPLEXITY_LIMIT")
    for view in document.get("bufferViews", []):
        length, offset = view.get("byteLength", 0), view.get("byteOffset", 0)
        if not isinstance(length, int) or not isinstance(offset, int) or (
                length < 0 or offset < 0 or length + offset > len(raw)):
            raise ValueError("INVALID_GLB_BUFFER_RANGE")
    accessors = document.get("accessors", [])
    mesh_sizes = []
    for mesh in document.get("meshes", []):
        face_count = 0
        for primitive in mesh.get("primitives", []):
            if primitive.get("mode", 4) != 4 or primitive.get("targets"):
                raise ValueError("STATIC_GLB_TRIANGLES_REQUIRED")
            accessor_id = primitive.get("indices", primitive.get("attributes", {}).get("POSITION"))
            if not isinstance(accessor_id, int) or not 0 <= accessor_id < len(accessors):
                raise ValueError("INVALID_GLB_MESH_ACCESSOR")
            face_count += accessors[accessor_id].get("count", 0) // 3
        mesh_sizes.append(face_count)
    nodes = document.get("nodes", [])
    if len(nodes) > 10_000:
        raise ValueError("GLB_SCENE_INSTANCE_LIMIT")
    if document.get("skins") or document.get("animations"):
        raise ValueError("STATIC_GLB_ONLY")
    parents = set()
    adjacency = {}
    expanded_faces = 0
    for index, node in enumerate(nodes):
        if "mesh" in node:
            mesh_id = node["mesh"]
            if not isinstance(mesh_id, int) or not 0 <= mesh_id < len(mesh_sizes):
                raise ValueError("INVALID_GLB_NODE_MESH")
            expanded_faces += mesh_sizes[mesh_id]
        children = node.get("children", [])
        for child in children:
            if not isinstance(child, int) or not 0 <= child < len(nodes) or child in parents:
                raise ValueError("INVALID_GLB_SCENE_TREE")
            parents.add(child)
        adjacency[index] = children
    if (expanded_faces if nodes else sum(mesh_sizes)) > face_limit:
        raise ValueError("GLB_EXPANDED_SCENE_COMPLEXITY_LIMIT")
    # The glTF node graph is a forest. Reject cycles before the loader traverses it.
    remaining = set(range(len(nodes)))
    roots = list(remaining - parents)
    while roots:
        current = roots.pop()
        if current not in remaining:
            raise ValueError("INVALID_GLB_SCENE_TREE")
        remaining.remove(current)
        roots.extend(adjacency[current])
    if remaining:
        raise ValueError("INVALID_GLB_SCENE_TREE")
    for item in document.get("buffers", []) + document.get("images", []):
        if "uri" in item and not item["uri"].startswith("data:"):
            raise ValueError("EXTERNAL_GLB_RESOURCE_FORBIDDEN")
    return expanded_faces if nodes else sum(mesh_sizes)


def _preflight_stl(raw):
    count = binary_face_count(raw, MAX_BINARY_STL_FACES)
    if count is not None:
        return count
    faces = vertices = 0
    for line in io.BytesIO(raw):
        keyword = line.split(maxsplit=1)[:1]
        faces += keyword == [b"facet"]
        vertices += keyword == [b"vertex"]
        if faces > MAX_FACES or vertices > MAX_FACES * 3:
            raise ValueError("MODEL_COMPLEXITY_LIMIT")


def load_mesh(raw: bytes, input_format: str, units: str, up_axis: str, *, candidate=False):
    fmt = input_format.lower().removeprefix(".")
    if fmt not in ("obj", "stl", "glb", "ply", "zip") or units not in ("mm", "cm", "m") or up_axis not in ("Y", "Z"):
        raise ValueError("UNSUPPORTED_FORMAT_OR_COORDINATES")
    if not raw or len(raw) > (MAX_GENERATED_BYTES if candidate else source_byte_limit(fmt)):
        raise ValueError("EMPTY_OR_OVERSIZED_MODEL")
    glb_limit = MAX_CANDIDATE_FACES if candidate else MAX_GLB_FACES
    dense_glb = fmt == "glb" and _validate_glb(raw, glb_limit) > 1_000_000
    binary_stl_count = _preflight_stl(raw) if fmt == "stl" else None
    if fmt == "obj":
        text = raw.decode("utf-8-sig")
        vertices = triangles = 0
        geometry_lines = []
        for line in io.StringIO(text):
            if len(line) > 65_536:
                raise ValueError("OBJ_LINE_COMPLEXITY_LIMIT")
            tokens = line.split()
            if not tokens:
                continue
            vertices += tokens[0] == "v"
            if tokens[0] == "f":
                if len(tokens) < 4 or len(tokens) > 2001:
                    raise ValueError("OBJ_FACE_COMPLEXITY_LIMIT")
                triangles += len(tokens) - 3
            if vertices > MAX_VERTICES or triangles > MAX_FACES:
                raise ValueError("MODEL_COMPLEXITY_LIMIT")
            if tokens[0] not in ("mtllib", "usemtl"):
                geometry_lines.append(line)
        # Geometry-only OBJ ingestion never resolves material or object paths.
        text = "".join(geometry_lines)
        raw_for_parser = text.encode()
    else:
        raw_for_parser = raw
    format_metadata = {}
    appearance = None
    from .gltf_scene import load_glb_appearance
    textured = (load_glb_appearance(raw, geometry_supported=True) if dense_glb
                else load_textured_glb(raw) if fmt == "glb"
                else load_obj_bundle(raw) if fmt == "zip" else None)
    if textured is not None:
        vertices, faces, appearance = textured
    elif binary_stl_count is not None:
        vertices, faces = decode_binary_stl(raw, binary_stl_count, MAX_DENSE_VERTICES)
        format_metadata["stlEncoding"] = "binary"
    elif fmt == "ply":
        vertices, faces, format_metadata = load_ply(raw, MAX_VERTICES, MAX_FACES)
    else:
        loaded = trimesh.load_scene(
            io.BytesIO(raw_for_parser), file_type=fmt, process=False,
            maintain_order=True, skip_materials=True,
        )
        model = loaded.to_geometry()
        if not isinstance(model, trimesh.Trimesh):
            raise ValueError("TRIANGLE_MESH_REQUIRED")
        vertices = np.asarray(model.vertices, dtype=np.float64)
        faces = np.asarray(model.faces, dtype=np.int64)
    # All format adapters enter the same float64 geometry pipeline. In particular,
    # glTF's float32 storage must not make fitting/refinement run in float32.
    vertices = np.asarray(vertices, dtype=np.float64)
    faces = np.asarray(faces)
    if vertices.ndim != 2 or vertices.shape[1] != 3 or faces.ndim != 2 or faces.shape[1] != 3:
        raise ValueError("TRIANGLE_MESH_REQUIRED")
    if not len(faces) or not len(vertices):
        raise ValueError("EMPTY_MODEL")
    face_limit = MAX_BINARY_STL_FACES if binary_stl_count is not None else glb_limit if fmt == "glb" else MAX_FACES
    vertex_limit = MAX_DENSE_VERTICES if fmt == "glb" or binary_stl_count is not None else MAX_VERTICES
    if len(faces) > face_limit or len(vertices) > vertex_limit:
        raise ValueError("MODEL_COMPLEXITY_LIMIT")
    if not np.all(np.isfinite(vertices)) or np.any(faces < 0) or np.any(faces >= len(vertices)):
        raise ValueError("INVALID_VERTEX_OR_INDEX")
    source_units, source_axis = ("m", "Y") if fmt == "glb" else (units, up_axis)
    factor = {"mm": 1.0, "cm": 10.0, "m": 1000.0}[source_units]
    vertices = vertices * factor
    if source_axis == "Z":
        vertices = vertices[:, [0, 2, 1]] * np.array([1, 1, -1])
    if not np.all(np.isfinite(vertices)):
        raise ValueError("INVALID_TRANSFORMED_VERTEX")
    if np.ptp(vertices, axis=0).max() > 100_000:
        raise ValueError("MODEL_DIMENSIONS_LIMIT_CHECK_UNITS")
    # STL and UV seams commonly repeat exact positions; weld exact duplicates only.
    # Original uploaded bytes remain immutable and independently hashable.
    if binary_stl_count is not None:
        count_before = binary_stl_count * 3
        mesh = Mesh(vertices, faces)
    else:
        _, first, inverse = np.unique(vertices, axis=0, return_index=True, return_inverse=True)
        order = np.argsort(first)
        remap = np.empty(len(order), dtype=np.int64)
        remap[order] = np.arange(len(order))
        count_before = len(vertices)
        if len(order) == len(vertices):
            mesh = Mesh(vertices, faces, appearance)
        else:
            mesh = Mesh(vertices[first[order]], remap[inverse][faces], appearance)
    metadata = {
        "format": fmt, "sha256": hashlib.sha256(raw).hexdigest(),
        "units": source_units, "upAxis": source_axis, "scaleToMm": factor,
        "exactDuplicateVerticesMerged": count_before - len(mesh.vertices),
        "geometryOnly": appearance is None,
        "texturesPreserved": bool(appearance and appearance.has_textures),
        **({"appearance": appearance.summary()} if appearance else {}),
        **(appearance.source_metadata or {} if appearance else {}),
        **format_metadata,
    }
    return mesh, metadata


def load_candidate_mesh(raw, fmt, units, up_axis):
    return load_mesh(raw, fmt, units, up_axis, candidate=True)


def _topology_summary(mesh: Mesh):
    stats = topology(mesh)
    return {
        "vertexCount": stats["vertices"], "faceCount": stats["faces"],
        "boundaryEdgeCount": stats["boundary_edges"],
        "nonManifoldEdgeCount": stats["nonmanifold_edges"],
        "degenerateFaceCount": stats["degenerate_faces"],
        "connectedComponents": stats["components"], "watertight": stats["watertight"],
        "consistentWinding": stats["consistent_winding"],
        "inconsistentWindingEdgeCount": stats["inconsistent_winding_edges"],
    }


def analyze(mesh: Mesh, asset_version_id: str, source: dict | None = None):
    lower, upper = mesh.vertices.min(axis=0), mesh.vertices.max(axis=0)
    stats = _topology_summary(mesh)
    input_quality = mesh_input_quality(mesh)
    multi = multi_boundary.prepare(mesh, stats, input_quality, _topology_summary)
    warnings, loops = [], []
    if stats["nonManifoldEdgeCount"]:
        warnings.append("NON_MANIFOLD_MESH_REQUIRES_MANUAL_REVIEW")
    if stats["degenerateFaceCount"]:
        warnings.append("DEGENERATE_FACES_REQUIRE_MANUAL_REVIEW")
    if not stats["consistentWinding"]:
        warnings.append("INCONSISTENT_WINDING_REQUIRES_MANUAL_REVIEW")
    try:
        boundaries = (multi[1] if multi else boundary_loops(mesh)) if 0 < stats["boundaryEdgeCount"] <= 20_000 or multi else []
        if stats["boundaryEdgeCount"] > 20_000:
            warnings.append("BOUNDARY_VISUALIZATION_LIMIT")
        if sum(len(loop) for loop in boundaries) > 20_000:
            warnings.append("BOUNDARY_VISUALIZATION_LIMIT")
        else:
            from .recognition_evidence import measure_boundaries
            recognition = measure_boundaries(multi[0] if multi else mesh, boundaries, upper-lower)
            for index, loop in enumerate(boundaries):
                if len(loop) < 3:
                    warnings.append("DEGENERATE_BOUNDARY_REQUIRES_MANUAL_REVIEW")
                    continue
                points = mesh.vertices[loop]
                center = points.mean(axis=0)
                _, _, vh = np.linalg.svd(points - center, full_matrices=False)
                residual = np.max(np.abs((points - center) @ vh[-1]))
                loops.append({
                    "id": f"B{index + 1:03d}", "vertexIndices": loop.tolist(),
                    "points": points.tolist(), "center": center.tolist(),
                    "perimeterMm": float(np.linalg.norm(points - np.roll(points, -1, axis=0),
                                                       axis=1).sum()),
                    "edgeCount": len(loop), "planarityResidualMm": float(residual),
                    "recognitionEvidence": recognition[index],
                    "methodEligibility": {} if len(mesh.faces) > MAX_FACES else boundary_method_eligibility(multi[0] if multi else mesh, loop),
                    "sampling": boundary_sampling(points),
                })
    except ValueError:
        warnings.append("BRANCHED_OR_OPEN_BOUNDARY_REQUIRES_MANUAL_REVIEW")
    if loops:
        warnings.append("OPEN_BOUNDARY_IS_NOT_AUTOMATICALLY_A_DEFECT_CONFIRM_FUNCTIONAL_OPENINGS")
    if len(loops) > 1:
        warnings.append("EXPLICIT_BOUNDARY_SELECTION_REQUIRED")
    if source and source.get("geometryOnly", not source.get("texturesPreserved")):
        warnings.append("GEOMETRY_ONLY_PREVIEW_MATERIALS_NOT_PRESERVED")
    if input_quality["duplicateFaceCount"]:
        warnings.append("DUPLICATE_TRIANGLES_REQUIRE_MANUAL_REVIEW")
    blockers = [warning for warning in warnings if warning in (
        "NON_MANIFOLD_MESH_REQUIRES_MANUAL_REVIEW", "DEGENERATE_FACES_REQUIRE_MANUAL_REVIEW",
        "INCONSISTENT_WINDING_REQUIRES_MANUAL_REVIEW",
        "BRANCHED_OR_OPEN_BOUNDARY_REQUIRES_MANUAL_REVIEW",
        "DUPLICATE_TRIANGLES_REQUIRE_MANUAL_REVIEW",
    )]
    diagnostics = []
    for code, count, message in (
        ("NON_MANIFOLD_MESH_REQUIRES_MANUAL_REVIEW", stats["nonManifoldEdgeCount"],
         "存在非流形边，请人工处理拓扑后重新分析。"),
        ("DEGENERATE_FACES_REQUIRE_MANUAL_REVIEW", stats["degenerateFaceCount"],
         "存在退化三角面，保留原输入并转人工处理。"),
        ("INCONSISTENT_WINDING_REQUIRES_MANUAL_REVIEW", stats["inconsistentWindingEdgeCount"],
         "相邻面的绕序不一致，自动补片暂不可执行。"),
        ("BRANCHED_OR_OPEN_BOUNDARY_REQUIRES_MANUAL_REVIEW",
         int("BRANCHED_OR_OPEN_BOUNDARY_REQUIRES_MANUAL_REVIEW" in warnings),
         "开放边界分叉或未形成闭环，需先人工确认。"),
        ("DUPLICATE_TRIANGLES_REQUIRE_MANUAL_REVIEW", input_quality["duplicateFaceCount"],
         "存在重复或反向重叠三角面，未自动删除，请人工处理后重新分析。"),
    ):
        if count:
            diagnostics.append({"code": code, "severity": "ERROR", "count": count,
                                "message": message, "blocksAutomaticRepair": True})
    if input_quality["unusedVertexCount"]:
        diagnostics.append({
            "code": "UNREFERENCED_VERTICES_PRESERVED", "severity": "WARNING",
            "count": input_quality["unusedVertexCount"], "blocksAutomaticRepair": False,
            "message": "部分顶点未被三角面使用；仍原样保留，不自动删除或移动，不据此判定扫描噪声。",
        })
    if stats["connectedComponents"] > 1:
        diagnostics.append({
            "code": "MULTIPLE_CONNECTED_COMPONENTS", "severity": "INFO",
            "count": stats["connectedComponents"], "blocksAutomaticRepair": False,
            "message": "输入包含多个连通部件；可能是正常多壳结构，不因此自动判为坏网格。",
        })
    if blockers:
        for loop in loops:
            for eligibility in loop["methodEligibility"].values():
                eligibility.update({
                    "fitEligible": eligibility["eligible"],
                    "fitReasonCode": eligibility["reasonCode"],
                    "eligible": False, "reasonCode": "INPUT_TOPOLOGY_BLOCKED",
                    "automaticRepairBlockers": blockers,
                })
    repairable = bool(loops) and not blockers and len(mesh.faces) <= MAX_FACES
    radial = None
    if repairable and len(loops) == 2 and len(mesh.faces) <= MAX_FACES:
        try:
            from .radial import radial_eligibility
            radial = radial_eligibility(mesh)
        except ImportError:
            radial = {"eligible": False, "reasonCode": "RADIAL_DEPENDENCIES_NOT_CONFIGURED",
                      "requiresHumanConfirmation": True}
        for loop in loops:
            loop["methodEligibility"]["radial_shell_patch_v1"] = radial
    cleanup = topology_cleanup.eligibility(mesh, stats, input_quality, _topology_summary)
    multi_fit = {"eligible": multi is not None, "requiresHumanConfirmation": True,
                 "boundaryLoopIds": [row["id"] for row in loops] if multi else []}
    if multi:
        multi_fit.update(removedDegenerateFaceCount=int(multi[2].sum()),
                         scope="ALL_EXPLICITLY_SELECTED_RESEARCH_PATCHES")
        for row in loops:
            row["methodEligibility"][multi_boundary.METHOD] = multi_fit.copy()
    from .parameter_candidates import attach
    attach(mesh, loops, repairable, cleanup)
    return {
        "kind": "MESH_ANALYSIS", "schemaVersion": 1, "assetVersionId": asset_version_id,
        "units": "mm", "upAxis": "Y",
        "bounds": {"min": lower.tolist(), "max": upper.tolist(),
                   "center": ((lower + upper) / 2).tolist(), "dimensions": (upper - lower).tolist()},
        **stats, "boundaryLoops": loops, "repairable": repairable or cleanup["eligible"] or bool(multi),
        "topologyCleanup": cleanup, "multiBoundaryPatch": multi_fit,
        "inputQuality": input_quality, "diagnostics": diagnostics,
        "automaticRepairBlockers": blockers,
        "supportedStrategies": sorted({
            method for loop in loops for method, eligibility in loop["methodEligibility"].items()
            if repairable and eligibility["eligible"]
        } | ({topology_cleanup.METHOD} if cleanup["eligible"] else set())
          | ({multi_boundary.METHOD} if multi else set())),
        "conditionalStrategies": (
            (["mirror_patch_v1"] if repairable and len(loops) == 1 and len(mesh.faces) <= MAX_FACES else []) +
            (["local_symmetry_patch_v1"] if repairable
             and len(mesh.faces) <= 500_000 and len(mesh.vertices) <= 250_000
             and any(6 <= len(item["vertexIndices"]) <= 1500 for item in loops)
             and (mesh.appearance is None or (not mesh.appearance.has_textures
                  and len(np.unique(mesh.appearance.material_ids)) == 1))
             and find_spec("scipy") is not None
             else [])),
        "warnings": warnings, "hasGroundTruth": False,
        "source": source or {}, "algorithmVersion": ALGORITHM_VERSION,
    }


def analyze_file(raw: bytes, payload: dict, output_dir: Path) -> Output:
    mesh, source = load_mesh(raw, payload["inputFormat"], payload["units"], payload["upAxis"],
                             candidate=payload.get("generatedInput") is True)
    if "presetAssembly" in payload:
        from .preset_assembly import preset_assembly_bytes

        # Keep the original source metadata, as for other derived inputs. The
        # working mesh is analysed afresh below; no measurements are replayed.
        working = preset_assembly_bytes(payload, source)
        mesh, _ = load_mesh(working, "glb", "m", "Y")
        del working
    preparation = None
    if payload.get("preprocessing") is not None:
        mesh, preparation = preprocess(mesh, payload["preprocessing"])
    output_dir.mkdir(parents=True, exist_ok=True)
    analysis = analyze(mesh, payload["assetVersionId"], source)
    if "presetAssembly" in payload:
        analysis["presetAssembly"] = dict(payload["presetAssembly"])
    if preparation is not None:
        analysis["preprocessing"] = preparation
    canonical, preview, report = (output_dir / name for name in (
        "canonical.glb" if mesh.appearance or len(mesh.faces) > MAX_FACES else "canonical.obj",
        "preview.glb", "analysis.json"))
    if canonical.suffix == ".glb":
        mesh.write_glb(canonical, geometry_only=mesh.appearance is None)
    else:
        mesh.write_obj(canonical)
    from .preview_lod import add_preview, LOD_THRESHOLD
    if len(mesh.faces) <= LOD_THRESHOLD:
        mesh.write_glb(preview)
    report.write_text(json.dumps(analysis, ensure_ascii=False, indent=2))
    return Output({"kind": "MESH_ANALYSIS", "assetVersionId": payload["assetVersionId"],
                   "analysis": analysis}, add_preview({"canonical": canonical, "preview": preview, "report": report}, "canonical", len(mesh.faces)))


def repair_file(raw: bytes, payload: dict, output_dir: Path, *, progress=None) -> Output:
    output = _repair_candidate(raw, payload, output_dir, progress=progress)
    from ..evaluation.geometry import frozen_quality, quality_checks
    quality = output.result["quality"]
    input_sha = hashlib.sha256(raw).hexdigest()
    if payload.get("upAxis") != "Y" or (payload.get("inputFormat") == "obj" and payload.get("units") != "mm"):
        input_sha = ""
    report = frozen_quality(output.files["candidate"], output.files.get("patch"), quality["after"], input_sha)
    # The repair contract records what the solver knew. The separately evaluated
    # withheld region becomes available only after the candidate is frozen.
    quality["independentGeometry"] = report
    quality["checks"] = [check for check in quality.get("checks", [])
                         if check["id"] not in ("shape_accuracy", "self_intersection_wall_thickness")] + quality_checks(report)
    output.files["report"].write_text(json.dumps(quality, ensure_ascii=False, indent=2))
    return output


def _repair_candidate(raw: bytes, payload: dict, output_dir: Path, *, progress=None) -> Output:
    start = time.monotonic()
    if payload.get("assumptionsConfirmed") is not True:
        raise ValueError("APPROVED_PLAN_REQUIRED")
    mesh, source = load_mesh(raw, payload["inputFormat"], payload["units"], payload["upAxis"],
                             candidate=payload.get("generatedInput") is True)
    before = analyze(mesh, payload["assetVersionId"], source)
    from .parameter_candidates import verify_measured_prior
    verify_measured_prior(before, payload)
    validate_repair_selection(payload, before)
    if payload.get("strategy") == multi_boundary.METHOD:
        from .preview_lod import add_preview
        quality, files = multi_boundary.execute(mesh, before, payload, output_dir, _topology_summary, load_candidate_mesh, ALGORITHM_VERSION, progress=progress)
        files = add_preview(files, "candidate", quality["after"]["faceCount"])
        return Output({"kind": "MESH_REPAIR", "assetVersionId": payload["assetVersionId"], "quality": quality}, files)

    if payload.get("strategy") == topology_cleanup.METHOD:
        quality, files = topology_cleanup.execute(mesh, before, payload, output_dir, _topology_summary,
                                                 load_candidate_mesh, ALGORITHM_VERSION)
        from .preview_lod import add_preview
        files = add_preview(files, "candidate", quality["after"]["faceCount"])
        return Output({"kind": "MESH_REPAIR", "assetVersionId": payload["assetVersionId"],
                       "quality": quality}, files)
    if not before["repairable"] or before["automaticRepairBlockers"]:
        raise ValueError("MESH_NOT_SUITABLE_FOR_AUTOMATIC_REPAIR")
    params = payload.get("parameters") or {}
    strategy = payload["strategy"]
    if strategy not in STRATEGIES:
        raise ValueError("UNSUPPORTED_REPAIR_STRATEGY")
    if strategy == "local_symmetry_patch_v1":
        try:
            from .local_symmetry import registered_local_symmetry
        except ImportError:
            raise ValueError("LOCAL_SYMMETRY_DEPENDENCIES_NOT_CONFIGURED") from None
        candidate, fit = registered_local_symmetry(mesh, params)
    elif strategy == "freeform_patch_v1":
        try:
            from .freeform import repair_freeform
        except ImportError:
            raise ValueError("FREEFORM_DEPENDENCIES_NOT_CONFIGURED") from None
        if set(params) - {"boundaryLoopId", "freeform"}:
            raise ValueError("INVALID_FREEFORM_PARAMETERS")
        candidate, fit = repair_freeform(mesh, params.get("boundaryLoopId"), params.get("freeform"))
    elif strategy == "radial_shell_patch_v1":
        try:
            from .radial import repair_radial
        except ImportError:
            raise ValueError("RADIAL_DEPENDENCIES_NOT_CONFIGURED") from None
        candidate, fit = repair_radial(mesh, params.get("boundaryLoopIds"))
    elif strategy == "mirror_patch_v1":
        if len(before["boundaryLoops"]) != 1:
            raise ValueError("MIRROR_REQUIRES_ONE_BOUNDARY")
        candidate, fit = mirror_surface(mesh, params.get("symmetryPlane"))
    else:
        candidate, fit = patch_surface(mesh, "planar" if strategy == "planar_patch_v1" else "cylinder",
                                       params.get("boundaryLoopId"))
    if len(candidate.faces) > MAX_FACES or len(candidate.vertices) > MAX_VERTICES:
        raise ValueError("CANDIDATE_COMPLEXITY_LIMIT")
    if not np.all(np.isfinite(candidate.vertices)):
        raise ValueError("CANDIDATE_NON_FINITE_GEOMETRY")
    after = _topology_summary(candidate)
    output_quality = mesh_input_quality(candidate)
    preserved_delta = float(np.max(np.abs(candidate.vertices[:len(mesh.vertices)] - mesh.vertices)))
    preserved_faces = bool(np.array_equal(candidate.faces[:len(mesh.faces)], mesh.faces))
    patch_faces = len(candidate.faces) - len(mesh.faces)
    passed = preserved_delta == 0 and preserved_faces and patch_faces > 0 and (
        after["nonManifoldEdgeCount"] <= before["nonManifoldEdgeCount"] and
        after["degenerateFaceCount"] <= before["degenerateFaceCount"] and
        after["boundaryEdgeCount"] < before["boundaryEdgeCount"] and
        after["consistentWinding"] and not output_quality["duplicateFaceCount"]
    )
    if not passed:
        raise ValueError("CANDIDATE_FAILED_INDEPENDENT_TOPOLOGY_CHECK")
    patch_quality = local_patch_quality(mesh, candidate)
    if patch_quality["localIntersection"]["status"] == "FAIL":
        raise ValueError("CANDIDATE_LOCAL_PATCH_INTERSECTION")
    if strategy in ("freeform_patch_v1", "local_symmetry_patch_v1") and patch_quality["localIntersection"]["status"] != "PASS":
        raise ValueError("FREEFORM_INTERSECTION_CHECK_INCOMPLETE")
    appearance = transfer_appearance(mesh, candidate, strategy, fit, params.get("boundaryLoopId"))
    quality = {
        "kind": "MESH_QUALITY", "schemaVersion": 1, "assetVersionId": payload["assetVersionId"],
        "algorithmVersion": ALGORITHM_VERSION, "strategy": strategy,
        "before": {key: before[key] for key in after}, "after": after,
        "observedVerticesMaxDeltaMm": preserved_delta, "observedFacesPreserved": preserved_faces,
        "patchFaceCount": patch_faces, "fit": fit,
        "localPatchQuality": patch_quality,
        "inputQuality": before["inputQuality"], "outputQuality": output_quality,
        "hasGroundTruth": False, "shapeAccuracy": "NOT_EVALUATED", "requiresHumanReview": True,
        "usesGPU": False, "usesGroundTruth": False, "checksPassed": passed,
        "checks": [
            {"id": "observed_geometry_preserved", "status": "PASS", "value": preserved_delta,
             "message": "输入规范化网格的顶点和面均保留"},
            {"id": "boundary_reduced", "status": "PASS", "value": after["boundaryEdgeCount"],
             "message": "目标边界已减少；其他功能开口不自动封闭"},
            {"id": "nonmanifold_and_winding", "status": "PASS",
             "message": "未增加非流形或退化面，绕序检查通过"},
            {"id": "duplicate_triangles", "status": "PASS", "value": 0,
             "message": "输出网格未检出同向或反向重复三角面"},
            {"id": "shape_accuracy", "status": "NOT_EVALUATED",
             "message": "无完整真值，不声明不可见缺失形状的真实误差"},
            {"id": "self_intersection_wall_thickness", "status": "NOT_EVALUATED",
             "message": "未执行全局自交与壁厚检查，不作为可制造性验收"},
        ],
        "elapsedSeconds": time.monotonic() - start,
        "appearance": appearance,
        **({"reconstructionMode": "RESEARCH_HYPOTHESIS",
            "intendedUse": "INTERNAL_RESEARCH_NOT_PRECISE_ORIGINAL_RESTORATION"}
           if strategy == "local_symmetry_patch_v1" else {}),
    }
    output_dir.mkdir(parents=True, exist_ok=True)
    candidate_file, patch_file, preview_file, report_file = (output_dir / name for name in (
        "candidate.obj", "patch.obj", "candidate.glb", "quality.json"))
    candidate.write_obj(candidate_file)
    candidate.write_glb(preview_file, len(mesh.faces))
    exported, _ = load_mesh(preview_file.read_bytes(), "glb", "m", "Y")
    exported_stats = _topology_summary(exported)
    exported_quality = mesh_input_quality(exported)
    if (exported_stats["nonManifoldEdgeCount"] > before["nonManifoldEdgeCount"]
            or exported_stats["degenerateFaceCount"] > before["degenerateFaceCount"]
            or not exported_stats["consistentWinding"]
            or exported_stats["boundaryEdgeCount"] >= before["boundaryEdgeCount"]
            or exported_quality["duplicateFaceCount"]):
        raise ValueError("CANDIDATE_EXPORT_ROUNDTRIP_CHECK_FAILED")
    quality["exportRoundtrip"] = {
        "checksPassed": True, "topology": exported_stats,
        "scope": "EXPORTED_GLB_RELOADED_WITH_EXACT_POSITION_WELDING",
    }
    exported_patch_quality = local_patch_quality(mesh, exported)
    if (exported_patch_quality["localIntersection"]["status"] == "FAIL"
            or strategy in ("freeform_patch_v1", "local_symmetry_patch_v1")
            and exported_patch_quality["localIntersection"]["status"] != "PASS"):
        raise ValueError("CANDIDATE_EXPORT_LOCAL_INTERSECTION_CHECK_FAILED")
    quality["exportRoundtrip"]["localPatchQuality"] = exported_patch_quality
    patch = Mesh(candidate.vertices, candidate.faces[len(mesh.faces):]).subset(
        np.ones(patch_faces, dtype=bool))
    patch.write_obj(patch_file)
    report_file.write_text(json.dumps(quality, ensure_ascii=False, indent=2))
    return Output({"kind": "MESH_REPAIR", "assetVersionId": payload["assetVersionId"],
                   "quality": quality}, {"candidate": candidate_file, "patch": patch_file,
                                         "preview": preview_file, "report": report_file})
