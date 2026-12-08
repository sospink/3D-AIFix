#!/usr/bin/env python3
"""Isolated P1 inputs: two planar holes, one removable island and two materials.

No business data or existing presentation assets are modified. All generated
inputs and offline evidence live under the ignored .run/p1-20261207 directory.
"""
from pathlib import Path
import hashlib
import io
import json
import struct
import sys
import zipfile

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services/worker/src"))
from aifix_worker.geometry.appearance import glb_document  # noqa: E402
from aifix_worker.geometry.pipeline import analyze_file  # noqa: E402

OUTPUT = ROOT / ".run/p1-20261207"


def sha(value):
    return hashlib.sha256(value).hexdigest()


def plate():
    nx, nz = 20, 15
    vertices = np.asarray([[x, y, z] for y in (0, 4)
                           for z in np.linspace(-30, 30, nz + 1)
                           for x in np.linspace(-40, 40, nx + 1)], dtype=float)
    stride, layer = nx + 1, (nx + 1) * (nz + 1)
    # A deliberate 0.4 mm sampled depression, far from either hole. Later
    # smoothing can therefore report an actual measured change rather than a
    # successful no-op on a perfectly uniform grid. It is not scan noise.
    vertices[layer + 7 * stride + 10, 1] = 3.6
    faces, material_ids = [], []

    def quad(a, b, c, d, material):
        faces.extend([[a, b, c], [a, c, d]])
        material_ids.extend([material, material])

    def v(x, z, top=False):
        return x + z * stride + (layer if top else 0)

    for z in range(nz):
        for x in range(nx):
            quad(v(x, z), v(x + 1, z), v(x + 1, z + 1), v(x, z + 1), 1)
            hole = (5 <= x < 8 and 4 <= z < 7) or (13 <= x < 16 and 9 <= z < 12)
            if not hole:
                quad(v(x, z, True), v(x, z + 1, True),
                     v(x + 1, z + 1, True), v(x + 1, z, True), 0)
    for x in range(nx):
        quad(v(x, 0), v(x, 0, True), v(x + 1, 0, True), v(x + 1, 0), 1)
        quad(v(x, nz), v(x + 1, nz), v(x + 1, nz, True), v(x, nz, True), 1)
    for z in range(nz):
        quad(v(0, z), v(0, z + 1), v(0, z + 1, True), v(0, z, True), 1)
        quad(v(nx, z), v(nx, z, True), v(nx, z + 1, True), v(nx, z + 1), 1)
    offset = len(vertices)
    island = np.array([[62, 0, 0], [65, 0, 0], [62, 3, 0], [62, 0, 3]])
    vertices = np.vstack([vertices, island])
    faces.extend((np.asarray([[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]]) + offset).tolist())
    material_ids.extend([1] * 4)
    return vertices, np.asarray(faces), np.asarray(material_ids)


def texture(colours):
    array = np.zeros((64, 64, 3), dtype=np.uint8)
    for y in range(64):
        for x in range(64):
            array[y, x] = colours[(x // 8 + y // 8) % 2]
    stream = io.BytesIO()
    Image.fromarray(array).save(stream, format="PNG")
    return stream.getvalue()


def resource_bundle(vertices, faces, material_ids):
    # cm/Z-up inverse of canonical mm/Y-up. Source bytes never use canonical units.
    coordinates = vertices[:, [0, 2, 1]] * np.array([.1, -.1, .1])
    lines = ["# P1 isolated generated input: centimetres, Z-up", "mtllib plate.mtl"]
    lines.extend("v %.9f %.9f %.9f" % tuple(row) for row in coordinates)
    face_lines = {0: [], 1: []}
    for index, face in enumerate(faces):
        points = vertices[face]
        # Per-corner UVs; the complete top sheet is one continuous material/chart.
        uv = np.stack([(points[:, 0] + 40) / 80, (points[:, 2] + 30) / 60], axis=1)
        lines.extend("vt %.9f %.9f" % tuple(pair) for pair in uv)
        face_lines[int(material_ids[index])].append(
            "f " + " ".join(f"{point + 1}/{index * 3 + corner + 1}"
                             for corner, point in enumerate(face)))
    for material, name in [(0, "surface"), (1, "shell")]:
        lines.append("usemtl " + name)
        lines.extend(face_lines[material])
    mtl = (
        "newmtl surface\nKd 1 1 1\nPr 0.6\nmap_Kd textures/surface.png\n\n"
        "newmtl shell\nKd 1 1 1\nPr 0.8\nmap_Kd textures/shell.png\n"
    )
    files = {
        "plate.obj": ("\n".join(lines) + "\n").encode(),
        "plate.mtl": mtl.encode(),
        "textures/surface.png": texture([(155, 184, 169), (143, 176, 159)]),
        "textures/shell.png": texture([(65, 79, 87), (72, 86, 94)]),
    }
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_STORED) as archive:
        for name, data in files.items():
            entry = zipfile.ZipInfo(name, date_time=(2026, 12, 7, 0, 0, 0))
            archive.writestr(entry, data)
    return stream.getvalue(), {name: sha(data) for name, data in files.items()}


def hierarchy_glb(canonical):
    document, binary = glb_document(canonical)
    primitives = document["meshes"][0]["primitives"]
    assert {primitive["material"] for primitive in primitives} == {0, 1}
    document["meshes"] = [{"name": "P1_" + str(index),
                           "primitives": [primitive for primitive in primitives
                                          if primitive["material"] == index]}
                           for index in (0, 1)]
    # Static hierarchy with real translation, rotation and non-uniform scale.
    # The 80×4×60 mm canonical plate becomes 30×6×160 mm in world space.
    half_angle = np.pi / 4
    document["nodes"] = [
        {"name": "assembly", "translation": [.15, .02, -.03],
         "rotation": [0, float(np.sin(half_angle)), 0, float(np.cos(half_angle))],
         "scale": [2, 1.5, .5], "children": [1]},
        {"name": "part-group", "translation": [.01, 0, .02], "children": [2, 3]},
        {"name": "top-and-floor", "mesh": 0},
        {"name": "shell-and-bottom", "mesh": 1},
    ]
    document["scenes"] = [{"nodes": [0]}]
    document["scene"] = 0
    encoded = json.dumps(document, separators=(",", ":")).encode()
    encoded += b" " * ((-len(encoded)) % 4)
    binary += b"\0" * ((-len(binary)) % 4)
    total = 12 + 8 + len(encoded) + 8 + len(binary)
    return (struct.pack("<III", 0x46546c67, 2, total)
            + struct.pack("<II", len(encoded), 0x4e4f534a) + encoded
            + struct.pack("<II", len(binary), 0x004e4942) + binary)


def generate(output=OUTPUT):
    output.mkdir(parents=True, exist_ok=True)
    vertices, faces, materials = plate()
    bundle, resource_hashes = resource_bundle(vertices, faces, materials)
    zip_path = output / "two-holes-with-island.zip"
    zip_path.write_bytes(bundle)
    payload = {"assetVersionId": "p1-offline", "inputFormat": "zip", "units": "cm", "upAxis": "Z"}
    baseline = analyze_file(bundle, payload, output / "offline/zip-analysis")
    analysis = baseline.result["analysis"]
    assert len(analysis["boundaryLoops"]) == 2 and analysis["connectedComponents"] == 2
    prepared = analyze_file(bundle, payload | {"preprocessing": {"keepLargestComponent": True}},
                            output / "offline/prepared-analysis")
    prepared_analysis = prepared.result["analysis"]
    assert prepared_analysis["connectedComponents"] == 1
    assert len(prepared_analysis["boundaryLoops"]) == 2
    assert prepared_analysis["source"]["texturesPreserved"]
    transformed = hierarchy_glb(prepared.files["canonical"].read_bytes())
    glb_path = output / "hierarchy-two-materials.glb"
    glb_path.write_bytes(transformed)
    glb_analysis = analyze_file(transformed, {
        "assetVersionId": "p1-hierarchy", "inputFormat": "glb", "units": "m", "upAxis": "Y",
    }, output / "offline/hierarchy-analysis").result["analysis"]
    dimensions = glb_analysis["bounds"]["dimensions"]
    assert np.allclose(dimensions, [30, 6, 160], atol=.0001), dimensions
    assert glb_analysis["source"]["texturesPreserved"]
    metadata = {
        "provenance": "ISOLATED_GENERATED_QA_INPUTS",
        "businessDataModified": False, "aiCallsMade": 0,
        "zip": {"path": str(zip_path.relative_to(ROOT)), "sha256": sha(bundle),
                "units": "cm", "upAxis": "Z", "resourceSha256": resource_hashes,
                "expectedComponents": 2, "expectedBoundaryLoops": 2,
                "preparedDimensionsMm": [80, 4, 60]},
        "hierarchy": {"path": str(glb_path.relative_to(ROOT)), "sha256": sha(transformed),
                      "units": "m", "upAxis": "Y", "expectedDimensionsMm": [30, 6, 160],
                      "materials": 2, "meshes": 2, "nodes": 4},
    }
    (output / "inputs.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n")
    print("PASS P1 input generation: ZIP two holes/two components; TRS GLB dimensions 30×6×160 mm")
    return metadata


if __name__ == "__main__":
    generate()
