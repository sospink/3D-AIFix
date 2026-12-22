import numpy as np
import pytest

from aifix_worker.geometry.context import validate_repair_selection
from aifix_worker.geometry.mesh_core import Mesh
from aifix_worker.geometry.pipeline import analyze_file, repair_file
from aifix_worker.geometry.multi_boundary import METHOD, native_helper


def open_two_tetrahedra():
    points = np.array([[0.0, 0.0, 0.0], [10.0, 0.0, 0.0], [0.0, 10.0, 0.0], [0.0, 0.0, 10.0]])
    faces = np.array([[0, 1, 3], [0, 3, 2], [1, 2, 3]])
    return Mesh(np.vstack([points, points + [25, 0, 0]]), np.vstack([faces, faces + 4, [0, 0, 1]]))


def test_batch_requires_saved_repair_on_every_boundary():
    ctx = {
        "assetVersionId": "a",
        "revision": 1,
        "source": "USER_PROVIDED",
        "preserveObservedGeometry": True,
        "selections": [
            {"boundaryLoopId": "B001", "role": "REPAIR"},
            {"boundaryLoopId": "B002", "role": "OPENING"},
        ],
    }
    with pytest.raises(ValueError, match="MULTI_BOUNDARY_ALL_LOOPS_MUST_BE_SAVED"):
        validate_repair_selection(
            {
                "assetVersionId": "a",
                "strategy": METHOD,
                "selectionContext": ctx,
                "parameters": {"boundaryLoopIds": ["B001", "B002"], "removeDegenerateFaces": True},
            },
            {"boundaryLoops": [{"id": "B001"}, {"id": "B002"}]},
        )


@pytest.mark.skipif(not native_helper(), reason="PMP helper not built")
@pytest.mark.parametrize(("single", "preserve"), [(True, False), (False, False), (False, True)])
def test_three_dimensional_infill_and_export(tmp_path, single, preserve, monkeypatch):
    model = open_two_tetrahedra()
    if single:
        model = Mesh(model.vertices[:4], model.faces[:3])
        # Exercise the dense single-ring dispatch with a compact integration fixture.
        monkeypatch.setattr("aifix_worker.geometry.multi_boundary.SINGLE_HOLE_MIN_FACES", 3)
    src = tmp_path / "input.glb"
    model.write_glb(src, geometry_only=True)
    p = {"assetVersionId": "original", "inputFormat": "glb", "units": "m", "upAxis": "Y"}
    analysis = analyze_file(src.read_bytes(), p, tmp_path / "analysis").result["analysis"]
    fit = analysis["multiBoundaryPatch"]
    assert fit["eligible"] and fit["boundaryLoopIds"] == (["B001"] if single else ["B001", "B002"])
    p.update(
        strategy=METHOD,
        assumptionsConfirmed=True,
        selectionContext={
            "assetVersionId": "original",
            "revision": 1,
            "source": "USER_PROVIDED",
            "preserveObservedGeometry": True,
            "selections": [
                {"boundaryLoopId": i, "role": "OPENING" if preserve and i == "B002" else "REPAIR"}
                for i in fit["boundaryLoopIds"]
            ],
        },
        parameters={
            "removeDegenerateFaces": True,
            "boundaryLoopIds": ["B001"] if preserve else fit["boundaryLoopIds"],
        },
    )
    events = []
    output = repair_file(src.read_bytes(), p, tmp_path / "candidate",
                         progress=lambda step, count: events.append((step, count)))
    repaired = 1 if single or preserve else 2
    assert events == [
        *(("PATCHING", i) for i in range(repaired + 1)),
        ("CHECKING", repaired), ("EXPORTING", repaired), ("VERIFYING", repaired),
    ]
    q = output.result["quality"]
    assert q["patchFaceCount"] == (1 if single or preserve else 2)
    assert q["multiBoundaryPatch"]["removedDegenerateFaceCount"] == (0 if single else 1)
    assert q["multiBoundaryPatch"]["method"] == "PMP_LOCAL_HOLE_FILLING"
    assert q["after"]["boundaryEdgeCount"] == (3 if preserve else 0)
    assert q["after"]["watertight"] is (not preserve)
    assert q["multiBoundaryPatch"]["preservedOpeningIds"] == (["B002"] if preserve else [])
    assert q["localPatchQuality"]["localIntersection"]["status"] == "PASS"
    assert q["exportRoundtrip"]["orientedFaceCoordinatesVerified"]


@pytest.mark.skipif(not native_helper(), reason="PMP helper not built")
def test_native_patch_intersecting_disconnected_component_is_rejected():
    from aifix_worker.geometry.multi_boundary import build

    model = open_two_tetrahedra()
    # A separate closed tetrahedron crosses the missing bottom of the first.
    pts = np.array([[2, 2, -1], [3, 2, 1], [2, 3, 1], [2, 2, 1]])
    faces = np.array([[0, 2, 1], [0, 1, 3], [1, 2, 3], [0, 3, 2]]) + 4
    mesh = Mesh(np.vstack([model.vertices[:4], pts]), np.vstack([model.faces[:3], faces]))
    contract = {"multiBoundaryPatch": {"eligible": True, "boundaryLoopIds": ["B001"]}}
    payload = {
        "parameters": {"boundaryLoopIds": ["B001"], "removeDegenerateFaces": True},
        "selectionContext": {"selections": [{"role": "REPAIR", "boundaryLoopId": "B001"}]},
    }
    with pytest.raises(ValueError, match="MULTI_BOUNDARY_PATCH_INTERSECTION_OR_BUDGET"):
        build(mesh, contract, payload)
