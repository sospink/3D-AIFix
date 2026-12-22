import io
import json
from pathlib import Path
import stat
import struct
import zipfile

import numpy as np
from PIL import Image
import pytest

from aifix_worker.geometry.appearance import Appearance, MaterialSlot, glb_document, _accessor
from aifix_worker.geometry.mesh_core import boundary_loops, topology
from aifix_worker.geometry.pipeline import analyze_file, load_mesh, repair_file

FIXTURES = Path(__file__).parent / "fixtures"


def picture(colour):
    output = io.BytesIO()
    Image.new("RGB", (8, 8), colour).save(output, format="PNG")
    return output.getvalue()


def material_image(tmp_path, multiple=False):
    mesh, _ = load_mesh((FIXTURES / "lid.obj").read_bytes(), "obj", "mm", "Z")
    uv = mesh.vertices[mesh.faces][:, :, [0, 2]] / 100 + .5
    ids = np.r_[np.zeros(len(mesh.faces) // 2, dtype=int),
                np.ones(len(mesh.faces) - len(mesh.faces) // 2, dtype=int)] if multiple else None
    second = MaterialSlot(picture((10, 120, 200)), "image/png",
                          {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": .2, "roughnessFactor": .6}, {})
    mesh.appearance = Appearance(
        uv, picture((160, 80, 40)), "image/png",
        {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0, "roughnessFactor": .8},
        {}, ids, (second,) if multiple else ())
    path = tmp_path / "multi.glb"
    mesh.write_glb(path)
    return path.read_bytes(), mesh


def repack(document, binary):
    encoded = json.dumps(document).encode()
    encoded += b" " * (-len(encoded) % 4)
    binary += b"\x00" * (-len(binary) % 4)
    return (struct.pack("<III", 0x46546C67, 2, 28 + len(encoded) + len(binary))
            + struct.pack("<II", len(encoded), 0x4E4F534A) + encoded
            + struct.pack("<II", len(binary), 0x004E4942) + binary)


def test_hierarchical_trs_and_matrix_are_applied_in_scene_order(tmp_path):
    raw, _ = material_image(tmp_path)
    original, _ = load_mesh(raw, "glb", "m", "Y")
    doc, binary = glb_document(raw)
    doc["nodes"] = [
        {"translation": [1, 2, 3], "rotation": [0, 0, np.sqrt(.5), np.sqrt(.5)], "children": [1]},
        {"mesh": 0, "matrix": [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, .1, .2, .3, 1]},
    ]
    loaded, source = load_mesh(repack(doc, binary), "glb", "m", "Y")
    scaled = original.vertices * [2, 3, 4] + [100, 200, 300]
    expected = np.column_stack((-scaled[:, 1], scaled[:, 0], scaled[:, 2])) + [1000, 2000, 3000]
    assert np.allclose(loaded.vertices, expected, atol=1e-6)
    assert np.array_equal(loaded.faces, original.faces)
    assert np.array_equal(loaded.appearance.face_uv, original.appearance.face_uv)
    assert source["nodeTransformsApplied"] and source["meshInstanceCount"] == 1


def test_multiple_instances_and_reflection_keep_winding_and_corner_uv(tmp_path):
    raw, _ = material_image(tmp_path)
    original, _ = load_mesh(raw, "glb", "m", "Y")
    doc, binary = glb_document(raw)
    doc["nodes"] = [{"mesh": 0}, {"mesh": 0, "scale": [-1, 1, 1], "translation": [.4, 0, 0]}]
    doc["scenes"] = [{"nodes": [0, 1]}]
    loaded, source = load_mesh(repack(doc, binary), "glb", "m", "Y")
    assert len(loaded.faces) == 2 * len(original.faces)
    assert source["meshInstanceCount"] == 2
    assert topology(loaded)["consistent_winding"]
    assert np.array_equal(loaded.appearance.face_uv[len(original.faces):],
                          original.appearance.face_uv[:, [0, 2, 1]])


def test_only_the_active_scene_is_expanded(tmp_path):
    raw, _ = material_image(tmp_path)
    doc, binary = glb_document(raw)
    doc["nodes"] = [{"mesh": 0}, {"mesh": 0, "translation": [10, 0, 0]}]
    doc["scenes"] = [{"nodes": [0]}, {"nodes": [1]}]
    doc["scene"] = 1
    loaded, source = load_mesh(repack(doc, binary), "glb", "m", "Y")
    assert loaded.vertices[:, 0].min() > 9000
    assert source["meshInstanceCount"] == 1


def test_multi_material_multi_image_round_trip_keeps_face_association_and_seams(tmp_path):
    raw, original = material_image(tmp_path, multiple=True)
    loaded, _ = load_mesh(raw, "glb", "m", "Y")
    assert np.array_equal(loaded.appearance.material_ids, original.appearance.material_ids)
    assert np.allclose(loaded.appearance.face_uv, original.appearance.face_uv, atol=1e-7)
    assert [slot.image for slot in loaded.appearance.material_slots] == [
        slot.image for slot in original.appearance.material_slots]
    result = analyze_file(raw, {"assetVersionId": "source", "inputFormat": "glb", "units": "m",
                               "upAxis": "Y"}, tmp_path / "analysis")
    canonical, _ = load_mesh(result.files["canonical"].read_bytes(), "glb", "m", "Y")
    assert np.array_equal(canonical.appearance.material_ids, original.appearance.material_ids)
    assert np.array_equal(canonical.appearance.face_uv, loaded.appearance.face_uv)


def test_material_primitives_share_position_accessors_without_duplicate_vertex_budget(tmp_path):
    raw, _ = material_image(tmp_path)
    original, _ = load_mesh(raw, "glb", "m", "Y")
    document, binary = glb_document(raw)
    primitive = document["meshes"][0]["primitives"][0]
    attributes = primitive["attributes"]
    count = document["accessors"][attributes["POSITION"]]["count"]
    original_indices = (_accessor(document, binary, primitive["indices"], "SCALAR", 1, integer=True)
                        .reshape(-1) if "indices" in primitive else np.arange(count))
    split = (len(original_indices) // 6) * 3
    primitives = []
    for material_id, indices in enumerate((original_indices[:split], original_indices[split:])):
        payload = indices.astype("<u4").tobytes()
        offset = len(binary)
        binary += payload
        view_id = len(document["bufferViews"])
        document["bufferViews"].append({"buffer": 0, "byteOffset": offset, "byteLength": len(payload)})
        accessor_id = len(document["accessors"])
        document["accessors"].append({"bufferView": view_id, "componentType": 5125,
                                      "count": len(indices), "type": "SCALAR"})
        primitives.append({"attributes": attributes, "indices": accessor_id, "material": material_id})
    document["meshes"][0]["primitives"] = primitives
    document["materials"].append(document["materials"][0].copy())
    document["buffers"][0]["byteLength"] = len(binary)
    loaded, source = load_mesh(repack(document, binary), "glb", "m", "Y")
    assert source["exactDuplicateVerticesMerged"] == count - len(original.vertices)
    assert np.array_equal(loaded.faces, original.faces)
    assert np.all(loaded.appearance.material_ids[:split // 3] == 0)
    assert np.all(loaded.appearance.material_ids[split // 3:] == 1)
    assert loaded.appearance.summary()["textureCount"] == 1


def test_patch_addition_retains_observed_materials_and_uses_local_boundary_material(tmp_path):
    raw, _ = material_image(tmp_path, multiple=True)
    source, _ = load_mesh(raw, "glb", "m", "Y")
    boundary = boundary_loops(source)[0]
    adjacent = np.any(np.isin(source.faces, boundary), axis=1)
    source.appearance.face_material[:] = 1
    source.appearance.face_material[adjacent] = 0
    input_path = tmp_path / "repair-input.glb"
    source.write_glb(input_path)
    result = repair_file(input_path.read_bytes(), {
        "assetVersionId": "source", "inputFormat": "glb", "units": "m", "upAxis": "Y",
        "strategy": "planar_patch_v1", "assumptionsConfirmed": True,
        "parameters": {"boundaryLoopId": "B001"},
    }, tmp_path / "repair")
    candidate, _ = load_mesh(result.files["preview"].read_bytes(), "glb", "m", "Y")
    assert np.array_equal(candidate.appearance.material_ids[:len(source.faces)],
                          source.appearance.material_ids)
    assert np.all(candidate.appearance.material_ids[len(source.faces):] == 0)
    assert result.result["quality"]["appearance"]["patchAppearance"] == "INFERRED_NOT_CAPTURED"


def test_material_count_and_aggregate_image_limits_are_enforced(tmp_path, monkeypatch):
    raw, _ = material_image(tmp_path, multiple=True)
    document, binary = glb_document(raw)
    document["materials"] *= 17
    with pytest.raises(ValueError, match="MATERIAL_COUNT_LIMIT"):
        load_mesh(repack(document, binary), "glb", "m", "Y")
    import aifix_worker.geometry.gltf_scene as adapter
    monkeypatch.setattr(adapter, "MAX_TOTAL_IMAGE_BYTES", 1)
    with pytest.raises(ValueError, match="TEXTURE_TOTAL_BYTES_LIMIT"):
        load_mesh(raw, "glb", "m", "Y")


@pytest.mark.parametrize("change,code", [
    ({"scale": [0, 1, 1]}, "GLB_SINGULAR_TRANSFORM"),
    ({"rotation": [1, 1, 1, 1]}, "INVALID_GLB_ROTATION"),
    ({"matrix": [1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]}, "GLB_NON_AFFINE_TRANSFORM"),
])
def test_invalid_transform_is_rejected(tmp_path, change, code):
    raw, _ = material_image(tmp_path)
    document, binary = glb_document(raw)
    document["nodes"][0].update(change)
    with pytest.raises(ValueError, match=code):
        load_mesh(repack(document, binary), "glb", "m", "Y")


def bundle(files, infos=None):
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for name, value in files.items():
            archive.writestr(infos[name] if infos and name in infos else name, value)
    return output.getvalue()


OBJ = b"""mtllib object.mtl
v 0 0 0
v 10 0 0
v 10 10 0
v 0 10 0
vt 0 0
vt 1 0
vt 1 1
vt 0 1
usemtl wood
f 1/1 2/2 3/3 4/4
"""
MTL = b"newmtl wood\nKd 1 1 1\nNs 20\nmap_Kd textures/wood.png\n"


def object_files():
    return {"model/object.obj": OBJ, "model/object.mtl": MTL,
            "model/textures/wood.png": picture((120, 80, 40))}


def test_zip_obj_mtl_and_embedded_image_create_real_canonical_glb(tmp_path):
    raw = bundle(object_files())
    result = analyze_file(raw, {"assetVersionId": "zip-source", "inputFormat": "zip",
                               "units": "cm", "upAxis": "Z"}, tmp_path)
    source = result.result["analysis"]["source"]
    assert source["resourcePackage"] and source["texturesPreserved"]
    canonical, _ = load_mesh(result.files["canonical"].read_bytes(), "glb", "m", "Y")
    assert np.ptp(canonical.vertices[:, 0]) == pytest.approx(100, abs=1e-5)
    assert np.ptp(canonical.vertices[:, 2]) == pytest.approx(100, abs=1e-5)
    assert canonical.appearance.image == object_files()["model/textures/wood.png"]
    assert len(canonical.faces) == 2
    assert canonical.appearance.face_uv.min() == 0 and canonical.appearance.face_uv.max() == 1
    assert source["materialConversion"] == "MTL_DIFFUSE_AND_NS_PR_PM_TO_PBR_NOT_FULL_PHOTOMETRY"


@pytest.mark.parametrize("name", ["../escape.png", "/absolute.obj", "C:/object.obj", "a\\b.png"])
def test_zip_traversal_and_platform_paths_are_rejected(name):
    with pytest.raises(ValueError, match="ZIP_UNSAFE_RESOURCE_PATH"):
        load_mesh(bundle({**object_files(), name: b"x"}), "zip", "mm", "Y")


def test_zip_symlink_and_zipbomb_are_rejected():
    info = zipfile.ZipInfo("model/link.png")
    info.create_system = 3
    info.external_attr = (stat.S_IFLNK | 0o777) << 16
    with pytest.raises(ValueError, match="ZIP_SPECIAL_FILE_FORBIDDEN"):
        load_mesh(bundle({"model/link.png": b"/etc/passwd"}, {"model/link.png": info}), "zip", "mm", "Y")
    with pytest.raises(ValueError, match="ZIP_EXPANSION_LIMIT"):
        load_mesh(bundle({"model.obj": b"v 0 0 0\n" * 100000}), "zip", "mm", "Y")


@pytest.mark.parametrize("alter,code", [
    (lambda files: {**files, "second.obj": OBJ}, "ZIP_SINGLE_OBJ_REQUIRED"),
    (lambda files: {**files, "model/object.mtl": MTL.replace(b"textures/wood.png", b"../wood.png")},
     "ZIP_UNSAFE_RESOURCE_PATH"),
    (lambda files: {**files, "model/object.mtl": MTL.replace(b"textures/wood.png", b"https://example.invalid/x.png")},
     "ZIP_UNSAFE_RESOURCE_PATH"),
    (lambda files: {key: value for key, value in files.items() if not key.endswith(".png")},
     "OBJ_TEXTURE_RESOURCE_MISSING"),
    (lambda files: {**files, "model/object.mtl": MTL + b"map_Bump textures/wood.png\n"},
     "OBJ_MTL_FEATURE_UNSUPPORTED"),
])
def test_zip_ambiguous_or_unsupported_materials_fail_explicitly(alter, code):
    with pytest.raises(ValueError, match=code):
        load_mesh(bundle(alter(object_files())), "zip", "mm", "Y")


def test_zip_multiple_materials_and_negative_indices_preserve_face_ids():
    files = object_files()
    files["model/object.obj"] = OBJ.replace(b"f 1/1 2/2 3/3 4/4", (
        b"f -4/-4 -3/-3 -2/-2\nusemtl blue\nf -4/-4 -2/-2 -1/-1"))
    files["model/object.mtl"] += b"newmtl blue\nKd 0.2 0.5 0.9\nPr 0.4\n"
    mesh, source = load_mesh(bundle(files), "zip", "mm", "Y")
    assert np.array_equal(mesh.appearance.material_ids, [0, 1])
    assert len(mesh.appearance.material_slots) == 2
    assert source["texturesPreserved"]
    assert np.array_equal(mesh.appearance.face_uv[0], [[0, 1], [1, 1], [1, 0]])
