import hashlib
import io
import json
from pathlib import Path
import struct

import numpy as np
import pytest
from PIL import Image

from aifix_worker.geometry.appearance import (
    Appearance, glb_document, MAX_IMAGE_BYTES, validate_image,
)
from aifix_worker.geometry.mesh_core import boundary_loops
from aifix_worker.geometry.pipeline import analyze_file, load_mesh, repair_file

FIXTURES = Path(__file__).parent / "fixtures"


def image_bytes(size=(16, 16)):
    image = Image.new("RGB", size, (75, 112, 94))
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def textured_fixture(tmp_path, name="lid", seams=False):
    mesh, _ = load_mesh((FIXTURES / f"{name}.obj").read_bytes(), "obj", "mm", "Z")
    coordinates = mesh.vertices[:, [0, 2]] / 100 + .5
    if name == "holder":
        boundary = mesh.vertices[boundary_loops(mesh)[0]]
        angle = np.arctan2(boundary[:, 2], boundary[:, 0])
        reference = np.arctan2(np.sin(angle).mean(), np.cos(angle).mean())
        angles = np.arctan2(mesh.vertices[:, 2], mesh.vertices[:, 0])
        angles = reference + np.angle(np.exp(1j * (angles - reference)))
        coordinates = np.column_stack((angles / (2 * np.pi) + .5, mesh.vertices[:, 1] / 100))
    face_uv = coordinates[mesh.faces]
    if seams:
        face_uv[::2, :, 0] += .25
    mesh.appearance = Appearance(face_uv, image_bytes(), "image/png",
                                 {"baseColorFactor": [1, 1, 1, 1],
                                  "metallicFactor": 0, "roughnessFactor": .55},
                                 {"wrapS": 10497, "wrapT": 10497})
    path = tmp_path / f"{name}.glb"
    mesh.write_glb(path)
    return path.read_bytes(), mesh


def repack(document, binary):
    encoded = json.dumps(document).encode()
    encoded += b" " * (-len(encoded) % 4)
    binary += b"\x00" * (-len(binary) % 4)
    return (struct.pack("<III", 0x46546C67, 2, 28 + len(encoded) + len(binary))
            + struct.pack("<II", len(encoded), 0x4E4F534A) + encoded
            + struct.pack("<II", len(binary), 0x004E4942) + binary)


@pytest.mark.parametrize("name,strategy", [
    ("lid", "planar_patch_v1"), ("holder", "cylindrical_patch_v1"),
    ("paperweight", "mirror_patch_v1"),
])
def test_textured_analysis_canonical_and_repair_keep_observed_appearance(tmp_path, name, strategy):
    raw, original = textured_fixture(tmp_path, name)
    payload = {"assetVersionId": "source", "inputFormat": "glb", "units": "m", "upAxis": "Y"}
    analysis = analyze_file(raw, payload, tmp_path / "analysis")
    assert analysis.files["canonical"].suffix == ".glb"
    assert analysis.result["analysis"]["source"]["texturesPreserved"] is True
    assert "GEOMETRY_ONLY_PREVIEW_MATERIALS_NOT_PRESERVED" not in analysis.result["analysis"]["warnings"]
    canonical_bytes = analysis.files["canonical"].read_bytes()
    canonical, _ = load_mesh(canonical_bytes, "glb", "m", "Y")
    assert canonical.vertices.dtype == np.float64
    assert canonical.appearance.image == original.appearance.image
    assert np.allclose(canonical.appearance.face_uv, original.appearance.face_uv, atol=1e-7)
    parameters = {"boundaryLoopId": "B001"}
    if name == "paperweight":
        parameters["symmetryPlane"] = {"normal": [1, 0, 0], "offsetMm": 0, "source": "user_confirmed"}
    result = repair_file(canonical_bytes, {**payload, "assetVersionId": "canonical",
                         "strategy": strategy, "assumptionsConfirmed": True,
                         "parameters": parameters}, tmp_path / "repair")
    candidate, _ = load_mesh(result.files["preview"].read_bytes(), "glb", "m", "Y")
    assert result.result["quality"]["checksPassed"]
    assert result.result["quality"]["observedVerticesMaxDeltaMm"] == 0
    assert result.result["quality"]["appearance"]["texturesPreserved"]
    assert result.result["quality"]["appearance"]["patchAppearance"] == "INFERRED_NOT_CAPTURED"
    assert result.result["quality"]["appearance"]["originalAppearanceAccuracy"] == "NOT_EVALUATED"
    assert candidate.appearance.image == original.appearance.image
    assert np.allclose(candidate.appearance.face_uv[:len(canonical.faces)],
                       canonical.appearance.face_uv, atol=1e-7)
    assert len(candidate.appearance.face_uv) > len(canonical.faces)
    assert np.all(np.isfinite(candidate.appearance.face_uv))
    assert result.result["quality"]["appearance"]["textureSha256"] == hashlib.sha256(
        original.appearance.image).hexdigest()


def test_uv_seams_survive_exact_geometry_welding(tmp_path):
    raw, original = textured_fixture(tmp_path, seams=True)
    loaded, metadata = load_mesh(raw, "glb", "m", "Y")
    assert metadata["exactDuplicateVerticesMerged"] > 0
    assert len(loaded.vertices) < len(loaded.faces) * 3
    assert np.allclose(loaded.appearance.face_uv, original.appearance.face_uv, atol=1e-7)
    assert loaded.appearance.face_uv.shape == (len(loaded.faces), 3, 2)


def test_incompatible_uv_charts_require_manual_mapping_instead_of_fake_texture_repair(tmp_path):
    raw, _ = textured_fixture(tmp_path, seams=True)
    payload = {"assetVersionId": "source", "inputFormat": "glb", "units": "m", "upAxis": "Y",
               "strategy": "planar_patch_v1", "assumptionsConfirmed": True,
               "parameters": {"boundaryLoopId": "B001"}}
    with pytest.raises(ValueError, match="TEXTURE_CHART_REQUIRES_MANUAL_MAPPING"):
        repair_file(raw, payload, tmp_path / "repair")


def test_external_texture_does_not_resolve_any_resource(tmp_path):
    raw, _ = textured_fixture(tmp_path)
    document, binary = glb_document(raw)
    document["images"][0] = {"uri": "https://example.invalid/private.png"}
    with pytest.raises(ValueError, match="EXTERNAL_GLB_RESOURCE_FORBIDDEN"):
        load_mesh(repack(document, binary), "glb", "m", "Y")


def test_additional_material_does_not_erase_observed_uv_or_pixels(tmp_path):
    raw, _ = textured_fixture(tmp_path)
    document, binary = glb_document(raw)
    document["materials"].append(document["materials"][0].copy())
    mesh, source = load_mesh(repack(document, binary), "glb", "m", "Y")
    assert len(mesh.appearance.material_slots) == 2
    assert source["texturesPreserved"]
    assert np.all(mesh.appearance.material_ids == 0)


def test_nonfinite_uv_is_rejected_before_export_or_repair(tmp_path):
    raw, _ = textured_fixture(tmp_path)
    document, binary = glb_document(raw)
    uv_id = document["meshes"][0]["primitives"][0]["attributes"]["TEXCOORD_0"]
    accessor = document["accessors"][uv_id]
    offset = document["bufferViews"][accessor["bufferView"]]["byteOffset"]
    altered = bytearray(binary)
    struct.pack_into("<f", altered, offset, float("nan"))
    with pytest.raises(ValueError, match="INVALID_TEXTURED_GLB_VALUES"):
        load_mesh(repack(document, bytes(altered)), "glb", "m", "Y")


def test_texture_dimensions_bytes_and_mime_are_checked():
    with pytest.raises(ValueError, match="TEXTURE_DIMENSIONS_LIMIT"):
        validate_image(image_bytes((4097, 1)), "image/png")
    with pytest.raises(ValueError, match="TEXTURE_BYTES_LIMIT"):
        validate_image(b"x" * (MAX_IMAGE_BYTES + 1), "image/png")
    with pytest.raises(ValueError, match="TEXTURE_MIME_MISMATCH"):
        validate_image(image_bytes(), "image/jpeg")
