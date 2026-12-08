import numpy as np
import pytest

from aifix_worker.geometry.mesh_core import Mesh
from aifix_worker.geometry.pipeline import analyze, repair_file, load_mesh


def tetrahedron(extra=True):
    vertices = np.array([[0.0, 0.0, 0.0], [10.0, 0.0, 0.0], [0.0, 10.0, 0.0], [0.0, 0.0, 10.0]])
    faces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]]
    if extra:
        faces.insert(2, [0, 0, 1])
    return Mesh(vertices, np.array(faces))


def test_actual_cleanup_roundtrip_and_zero_added_patch(tmp_path):
    mesh = tetrahedron()
    source = tmp_path / "input.glb"
    mesh.write_glb(source, geometry_only=True)
    raw = source.read_bytes()
    initial, _ = load_mesh(raw, "glb", "m", "Y")
    result = repair_file(
        raw,
        {
            "inputFormat": "glb",
            "units": "m",
            "upAxis": "Y",
            "assetVersionId": "mesh1",
            "strategy": "topology_cleanup_v1",
            "assumptionsConfirmed": True,
            "parameters": {"removeDegenerateFaces": True},
        },
        tmp_path / "out",
    )
    assert set(result.files) == {"candidate", "preview", "report"}
    quality = result.result["quality"]
    assert quality["topologyCleanup"]["removedFaceIndices"] == [2]
    assert (
        quality["after"]["watertight"]
        and quality["exportRoundtrip"]["orientedFaceCoordinatesVerified"]
    )
    assert quality["patchFaceCount"] == 0 and not quality["observedFacesPreserved"]
    candidate = Mesh.read_obj(result.files["candidate"])
    np.testing.assert_array_equal(candidate.faces, initial.faces[[0, 1, 3, 4]])
    np.testing.assert_allclose(candidate.vertices, initial.vertices, atol=1e-12, rtol=0)


@pytest.mark.parametrize("case", ["open", "clean", "positive_area", "duplicate"])
def test_does_not_offer_cleanup_which_cannot_pass(case):
    mesh = tetrahedron(extra=case != "clean")
    if case == "open":
        mesh.faces = mesh.faces[:-1]
    if case == "positive_area":
        mesh.vertices = np.vstack([mesh.vertices, [0, 1e-12, 0]])
        mesh.faces = np.vstack([mesh.faces, [0, 1, 4]])
    if case == "duplicate":
        mesh.faces = np.vstack([mesh.faces, mesh.faces[0]])
    analysis = analyze(mesh, "mesh1")
    assert not analysis["topologyCleanup"]["eligible"]
    assert "topology_cleanup_v1" not in analysis["supportedStrategies"]


@pytest.mark.parametrize(
    "params", [{}, {"removeDegenerateFaces": 1}, {"removeDegenerateFaces": True, "extra": 1}]
)
def test_only_explicit_topology_strategy_allowed(tmp_path, params):
    path = tmp_path / "in.glb"
    tetrahedron().write_glb(path, geometry_only=True)
    with pytest.raises(ValueError, match="TOPOLOGY_CLEANUP_SCOPE_INVALID"):
        repair_file(
            path.read_bytes(),
            {
                "inputFormat": "glb",
                "units": "m",
                "upAxis": "Y",
                "assetVersionId": "mesh1",
                "strategy": "topology_cleanup_v1",
                "assumptionsConfirmed": True,
                "parameters": params,
            },
            tmp_path / "out",
        )
