import numpy as np
import trimesh

from aifix_worker.geometry.appearance import Appearance, glb_document
from aifix_worker.geometry.mesh_core import Mesh
from aifix_worker.geometry.pipeline import load_mesh


def test_large_material_mesh_roundtrip_reuses_render_vertices_without_relaxing_limits(tmp_path):
    large = trimesh.creation.icosphere(subdivisions=7, radius=20)
    small = trimesh.creation.icosphere(subdivisions=5, radius=4)
    vertices = np.vstack((large.vertices, small.vertices+[50, 0, 0]))
    faces = np.vstack((large.faces, small.faces+len(large.vertices)))
    assert len(faces)*3 > 1_000_000 and len(vertices) < 200_000
    appearance = Appearance(np.zeros((len(faces), 3, 2)), None, None,
                            {"baseColorFactor": [.6, .7, .8, 1], "roughnessFactor": .7,
                             "metallicFactor": 0}, {})
    source = Mesh(vertices, faces, appearance)
    path = tmp_path/"indexed.glb"
    source.write_glb(path)
    document, _ = glb_document(path.read_bytes())
    primitive = document["meshes"][0]["primitives"][0]
    assert "indices" in primitive
    assert document["accessors"][primitive["attributes"]["POSITION"]]["count"] == len(vertices)
    assert document["accessors"][primitive["indices"]]["count"] == len(faces)*3
    loaded, _ = load_mesh(path.read_bytes(), "glb", "m", "Y")
    assert len(loaded.vertices) == len(vertices)
    assert np.array_equal(loaded.faces, faces)
    np.testing.assert_allclose(loaded.vertices, vertices, atol=5e-6)
    assert np.array_equal(loaded.appearance.face_uv, appearance.face_uv)
