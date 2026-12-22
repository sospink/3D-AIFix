import numpy as np
import pytest

from aifix_worker.exhibit.armadillo import attach
from aifix_worker.exhibit.gltf import Document
from aifix_worker.exhibit_motion import check_surface


def appearance(path):
    """Minimal embedded appearance with indexed geometry, UVs, and a material image."""
    model = Document.__new__(Document)
    model.bin = bytearray()
    model.primitive = {"attributes": {}, "material": 0}
    model.doc = {
        "asset": {"version": "2.0"},
        "accessors": [], "bufferViews": [], "buffers": [{"byteLength": 0}],
        "nodes": [{"mesh": 0}], "scenes": [{"nodes": [0]}], "scene": 0,
        "meshes": [{"primitives": [model.primitive]}],
        "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}],
        "textures": [{"source": 0}],
    }
    model.primitive["indices"] = model.append([0, 1, 2], "SCALAR", 5123)
    model.primitive["attributes"]["POSITION"] = model.append(np.eye(3), "VEC3")
    model.primitive["attributes"]["TEXCOORD_0"] = model.append(np.eye(3, 2), "VEC2")
    model.doc["images"] = [{"bufferView": len(model.doc["bufferViews"]), "mimeType": "image/png"}]
    model.doc["bufferViews"].append({"buffer": 0, "byteOffset": len(model.bin), "byteLength": 5})
    model.bin.extend(b"image")
    model.save(path)


def frames():
    names = ["Pelvis"] + [side + joint for side in ("L_", "R_") for joint in
                           ("Hip", "Knee", "Ankle", "Shoulder", "Elbow", "Wrist")]
    return [{name: [idx, step, idx + step] for idx, name in enumerate(names)} for step in range(3)]


def test_motion_preflight_rejects_changed_surface_with_same_face_count(tmp_path):
    model = tmp_path / "exhibit.glb"
    appearance(model)
    source = Document(model)
    edited = Document(model)
    check_surface(source, edited)
    edited.primitive["attributes"]["POSITION"] = edited.append(np.eye(3) * 2, "VEC3")
    with pytest.raises(ValueError, match="EXHIBIT_MOTION_TOPOLOGY_MISMATCH"):
        check_surface(source, edited)


def test_repeated_motion_replacement_keeps_one_rig_and_original_appearance(tmp_path):
    model = tmp_path / "exhibit.glb"
    appearance(model)
    original = Document(model)
    sizes = []
    for _ in range(3):
        cleaned = Document(model, replace_motion=True)
        assert cleaned.doc["accessors"] == original.doc["accessors"]
        assert cleaned.doc["bufferViews"] == original.doc["bufferViews"]
        assert cleaned.bin == original.bin[:len(cleaned.bin)]
        for field in ("meshes", "textures", "images", "materials"):
            assert cleaned.doc[field] == original.doc[field]
        attach(cleaned, frames())
        cleaned.save(model)
        sizes.append(model.stat().st_size)
    assert len(set(sizes)) == 1


def test_custom_extension_referencing_rig_data_cannot_be_silently_dropped(tmp_path):
    model = tmp_path / "extended.glb"
    appearance(model)
    source = Document(model)
    attach(source, frames())
    source.primitive["extensions"] = {"EXAMPLE_custom": {"accessor": len(source.doc["accessors"]) - 1}}
    source.save(model)
    with pytest.raises(ValueError, match="EXHIBIT_RIG_UNSUPPORTED"):
        Document(model, replace_motion=True)
