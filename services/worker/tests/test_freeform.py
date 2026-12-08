import numpy as np
import pytest

pytest.importorskip("scipy")
pytest.importorskip("triangle")

from aifix_worker.geometry.mesh_core import Mesh, boundary_loops, topology
from aifix_worker.geometry.freeform import freeform_eligibility, repair_freeform
from aifix_worker.geometry.pipeline import repair_file
from aifix_worker.geometry.patch_quality import _triangles_intersect, local_patch_quality


def curved_sheet():
    x, y = np.meshgrid(np.linspace(-12, 12, 33), np.linspace(-12, 12, 33))
    vertices = np.column_stack((x.ravel(), y.ravel(),
                               (.009*x*x + .005*y*y + .003*x*y
                                + .08*np.sin(x/5)*np.cos(y/4)).ravel()))
    faces = []
    for row in range(32):
        for col in range(32):
            a = row*33+col
            faces.extend([[a, a+1, a+34], [a, a+34, a+33]])
    faces = np.asarray(faces)
    centres = vertices[faces].mean(axis=1)
    damaged_faces = faces[np.linalg.norm(centres[:, :2], axis=1) > 3.7]
    used, inverse = np.unique(damaged_faces, return_inverse=True)
    return Mesh(vertices[used], inverse.reshape(-1, 3))


def target(mesh):
    loops = boundary_loops(mesh)
    return next((f"B{i+1:03d}", loop) for i, loop in enumerate(loops)
                if np.linalg.norm(mesh.vertices[loop, :2], axis=1).max() < 6)


def test_curved_observed_only_patch_preserves_input_and_survives_export(tmp_path):
    mesh = curved_sheet()
    boundary_id, loop = target(mesh)
    fit = freeform_eligibility(mesh, loop)
    assert fit["eligible"], fit
    assert fit["fit"]["observedHoldout"]["p95Mm"] < .2
    result, details = repair_freeform(mesh, boundary_id)
    assert np.array_equal(result.vertices[:len(mesh.vertices)], mesh.vertices)
    assert np.array_equal(result.faces[:len(mesh.faces)], mesh.faces)
    assert len(result.faces) > len(mesh.faces)
    assert topology(result)["boundary_edges"] < topology(mesh)["boundary_edges"]
    path = tmp_path/"damaged.obj"
    mesh.write_obj(path)
    payload = {"assetVersionId": "v", "inputFormat": "obj", "units": "mm", "upAxis": "Y",
               "strategy": "freeform_patch_v1", "assumptionsConfirmed": True,
               "parameters": {"boundaryLoopId": boundary_id},
               "selectionContext": {"assetVersionId": "v", "revision": 1, "source": "USER_PROVIDED",
                                    "preserveObservedGeometry": True,
                                    "selections": [{"boundaryLoopId": boundary_id, "role": "REPAIR"}]}}
    output = repair_file(path.read_bytes(), payload, tmp_path/"repair")
    quality = output.result["quality"]
    assert quality["exportRoundtrip"]["checksPassed"]
    assert quality["localPatchQuality"]["localIntersection"]["status"] == "PASS"
    assert quality["shapeAccuracy"] == "NOT_EVALUATED"


def test_external_boundary_and_overlapping_chart_are_not_a_hole():
    mesh = curved_sheet()
    outer = max(boundary_loops(mesh), key=len)
    eligibility = freeform_eligibility(mesh, outer)
    assert not eligibility["eligible"]
    assert eligibility["reasonCode"] == "FREEFORM_CHART_OVERLAPS_OBSERVED_SURFACE"


def test_chart_is_pose_invariant_and_rejects_vertical_fold():
    mesh = curved_sheet()
    boundary_id, loop = target(mesh)
    candidate, _ = repair_freeform(mesh, boundary_id)
    x, y = .7, -.4
    rx = np.array([[1, 0, 0], [0, np.cos(x), -np.sin(x)], [0, np.sin(x), np.cos(x)]])
    ry = np.array([[np.cos(y), 0, np.sin(y)], [0, 1, 0], [-np.sin(y), 0, np.cos(y)]])
    rotated = Mesh(mesh.vertices @ (ry @ rx).T + [20, -7, 9], mesh.faces.copy())
    assert freeform_eligibility(rotated, loop)["eligible"]
    repaired, _ = repair_freeform(rotated, boundary_id)
    assert len(repaired.faces) > len(rotated.faces)
    assert np.array_equal(repaired.vertices[:len(rotated.vertices)], rotated.vertices)
    folded = Mesh(mesh.vertices.copy(), mesh.faces.copy())
    near = (np.linalg.norm(folded.vertices[:, :2], axis=1) < 5) & ~np.isin(np.arange(len(mesh.vertices)), loop)
    folded.vertices[near, 2] += 30
    assert not freeform_eligibility(folded, loop)["eligible"]


@pytest.mark.parametrize("options", [{"smoothing": -1}, {"maxDeviationMm": 20},
                                    {"targetEdgeMm": float("nan")}, {"code": "x"},
                                    {"smoothing": True}])
def test_invalid_freedom_is_rejected(options):
    mesh = curved_sheet()
    with pytest.raises(ValueError, match="INVALID_FREEFORM_PARAMETERS"):
        repair_freeform(mesh, target(mesh)[0], options)


def test_real_crossings_coplanar_overlap_and_separation():
    a = np.array([[[0, 0, 0], [3, 0, 0], [0, 3, 0]]], dtype=float)
    crossing = np.array([[[.5, .5, -1], [.5, .5, 1], [2, 1, 0]]])
    assert _triangles_intersect(a, crossing)[0]
    assert _triangles_intersect(a, a+.2*np.array([1, 1, 0]))[0]
    assert not _triangles_intersect(a, a+[4, 4, 0])[0]
    assert not _triangles_intersect(a, a+[0, 0, .1])[0]
    mesh = Mesh(a[0], np.array([[0, 1, 2]]))
    candidate = Mesh(np.vstack((a[0], crossing[0])), np.array([[0, 1, 2], [3, 4, 5]]))
    report = local_patch_quality(mesh, candidate)
    assert report["localIntersection"]["status"] == "FAIL"
    assert report["localIntersection"]["intersectionCount"] == 1
    assert local_patch_quality(mesh, candidate, pair_budget=0)["localIntersection"]["status"] == "INCOMPLETE"


def test_large_source_broadphase_keeps_every_face_that_can_intersect_the_patch():
    # Repeated distant faces keep this focused on the broad phase, not topology
    # validation (which belongs to the production pipeline before these checks).
    vertices = np.array([[0, 0, 0], [3, 0, 0], [0, 3, 0],
                         [100, 100, 0], [103, 100, 0], [100, 103, 0]], dtype=float)
    faces = np.vstack(([[0, 1, 2]], np.tile([3, 4, 5], (200_001, 1))))
    source = Mesh(vertices, faces)
    candidate = Mesh(np.vstack((vertices, [[.5, .5, -1], [.5, .5, 1], [2, 1, 0]])),
                     np.vstack((faces, [[6, 7, 8]])))
    report = local_patch_quality(source, candidate)
    assert report["selectedSourceFaces"] == 1
    assert report["fullSourceFaceCount"] == len(faces)
    assert report["localIntersection"]["status"] == "FAIL"
    assert report["localIntersection"]["intersectionCount"] == 1
