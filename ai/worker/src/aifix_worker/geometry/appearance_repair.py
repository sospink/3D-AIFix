"""Explicitly inferred patch UV, never a claim about invisible original texture."""
import numpy as np

from .mesh_core import boundary_loops


def _mirrored_uv(source, candidate, fit):
    plane = fit["symmetry_plane"]
    normal, offset = np.asarray(plane["normal"]), plane["offset_mm"]

    def key(points):
        return tuple(sorted(tuple(np.round(point, 7)) for point in points))

    triangles = source.vertices[source.faces]
    lookup = {key(triangle): index for index, triangle in enumerate(triangles)}
    output, material_ids = [], []
    for face in candidate.faces[len(source.faces):]:
        reflected = candidate.vertices[face].copy()
        reflected -= 2 * (reflected @ normal - offset)[:, None] * normal
        index = lookup.get(key(reflected))
        if index is None:
            raise ValueError("MIRRORED_TEXTURE_CORRESPONDENCE_FAILED")
        source_triangle = triangles[index]
        order = np.linalg.norm(reflected[:, None] - source_triangle[None], axis=2).argmin(axis=1)
        output.append(source.appearance.face_uv[index][order])
        material_ids.append(source.appearance.material_ids[index])
    return (np.asarray(output), np.asarray(material_ids, dtype=np.int64),
            {"method": "CONFIRMED_SYMMETRY_UV_TRANSFER"})


def _local_uv(source, candidate, strategy, fit, boundary_id):
    loops = boundary_loops(source)
    loop = next((value for i, value in enumerate(loops) if f"B{i + 1:03d}" == boundary_id),
                loops[0] if len(loops) == 1 else None)
    if loop is None:
        raise ValueError("TEXTURE_BOUNDARY_NOT_FOUND")
    adjacent = np.flatnonzero(np.any(np.isin(source.faces, loop), axis=1))
    materials = np.unique(source.appearance.material_ids[adjacent])
    if len(materials) != 1:
        raise ValueError("PATCH_MATERIAL_BOUNDARY_REQUIRES_MANUAL_MAPPING")
    material_id = int(materials[0])
    patch_materials = np.full(len(candidate.faces) - len(source.faces), material_id, dtype=np.int64)
    if not source.appearance.material_slots[material_id].image:
        return (np.zeros((len(patch_materials), 3, 2)), patch_materials,
                {"method": "LOCAL_CONSTANT_MATERIAL"})
    points = source.vertices[source.faces[adjacent]].reshape(-1, 3)
    uv = source.appearance.face_uv[adjacent].reshape(-1, 2)
    patch = candidate.vertices[candidate.faces[len(source.faces):]].reshape(-1, 3)
    if strategy == "cylindrical_patch_v1":
        axis, origin = np.asarray(fit["axis"]), np.asarray(fit["axisPointMm"])
        helper = np.eye(3)[np.argmin(abs(axis))]
        basis_u = np.cross(axis, helper)
        basis_u /= np.linalg.norm(basis_u)
        basis_v = np.cross(axis, basis_u)
        boundary = source.vertices[loop] - origin
        angles = np.arctan2(boundary @ basis_v, boundary @ basis_u)
        reference = np.arctan2(np.sin(angles).mean(), np.cos(angles).mean())

        def parameters(values):
            relative = values - origin
            angle = np.arctan2(relative @ basis_v, relative @ basis_u)
            angle = reference + np.angle(np.exp(1j * (angle - reference)))
            return np.column_stack((angle * fit["radiusMm"], relative @ axis))
    else:
        normal, origin = np.asarray(fit["planeNormal"]), np.asarray(fit["planeOriginMm"])
        helper = np.eye(3)[np.argmin(abs(normal))]
        basis_u = np.cross(normal, helper)
        basis_u /= np.linalg.norm(basis_u)
        basis_v = np.cross(normal, basis_u)

        def parameters(values):
            relative = values - origin
            return np.column_stack((relative @ basis_u, relative @ basis_v))

    coordinates = parameters(points)
    design = np.column_stack((coordinates, np.ones(len(points))))
    coefficient, _, rank, _ = np.linalg.lstsq(design, uv, rcond=None)
    if rank < 3:
        raise ValueError("TEXTURE_CHART_FIT_UNDERDETERMINED")
    residual = float(np.linalg.norm(design @ coefficient - uv, axis=1).max())
    # Crossing UV atlas seams cannot be safely filled by one affine chart.
    if residual > .05:
        raise ValueError("TEXTURE_CHART_REQUIRES_MANUAL_MAPPING")
    patch_parameters = parameters(patch)
    inferred = np.column_stack((patch_parameters, np.ones(len(patch)))) @ coefficient
    return inferred.reshape(-1, 3, 2), patch_materials, {
        "method": "LOCAL_SURFACE_AFFINE_UV", "maxObservedChartResidualUv": residual,
        "supportFaceCount": len(adjacent),
    }


def transfer_appearance(source, candidate, strategy, fit, boundary_id=None):
    if source.appearance is None:
        return {"texturesPreserved": False, "patchAppearance": "GEOMETRY_HIGHLIGHT_ONLY"}
    if strategy == "local_symmetry_patch_v1":
        materials = np.unique(source.appearance.material_ids)
        if source.appearance.has_textures or len(materials) != 1:
            raise ValueError("LOCAL_SYMMETRY_SINGLE_UNTEXTURED_MATERIAL_REQUIRED")
        appearance = source.appearance
        count = len(candidate.faces)-len(source.faces)
        candidate.appearance = appearance.with_faces(
            np.concatenate((appearance.face_uv, np.zeros((count, 3, 2)))),
            np.concatenate((appearance.material_ids, np.full(count, materials[0], dtype=np.int64))))
        return {**candidate.appearance.summary(), "texturesPreserved": False,
                "patchAppearance": "INFERRED_NOT_CAPTURED",
                "originalAppearanceAccuracy": "NOT_EVALUATED",
                "note": "观测面的单一基础材质与UV保留；新增部件使用相同基础材质，不推断真实纹理。"}
    patch_uv, patch_materials, details = (
        _mirrored_uv(source, candidate, fit) if strategy == "mirror_patch_v1"
        else _local_uv(source, candidate, strategy, fit, boundary_id))
    appearance = source.appearance
    candidate.appearance = appearance.with_faces(
        np.concatenate((appearance.face_uv, patch_uv)),
        np.concatenate((appearance.material_ids, patch_materials)))
    return {**appearance.summary(), "texturesPreserved": appearance.has_textures,
            "patchAppearance": "INFERRED_NOT_CAPTURED",
            "patchUvInference": details, "originalAppearanceAccuracy": "NOT_EVALUATED",
            "note": ("观测面的贴图与UV已保留；补片外观由局部UV或已确认对称先验推断，不代表缺失区域原始纹理。"
                     if appearance.has_textures else
                     "观测面的基础材质与UV已保留；补片材质由邻域或已确认对称先验推断，不代表缺失区域原始外观。")}
