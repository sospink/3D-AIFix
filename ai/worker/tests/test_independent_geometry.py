import numpy as np
import pytest
import trimesh

from aifix_worker.evaluation.geometry import (
    DONOR_INPUTS,
    intersections,
    shape_accuracy,
    wall_thickness,
)
from aifix_worker.geometry.mesh_core import Mesh


def test_crossing_triangles_and_budget_never_report_pass():
    mesh = Mesh(
        np.array(
            [[-1.0, 0, 0], [1, 0, 0], [0, 1.0, 0], [0, 0.5, -1.0], [0, 0.5, 1], [0.5, 0.5, 0]]
        ),
        np.arange(6).reshape(2, 3),
    )
    assert intersections(mesh)["intersectionCount"] == 1
    limited = intersections(mesh, pair_limit=0)
    assert limited["status"] == "INCOMPLETE" and not limited["allEligiblePairsChecked"]


def test_measured_box_wall_uses_declared_threshold_only_when_supplied():
    shape = trimesh.creation.box(extents=[2, 5, 10])
    box = Mesh(shape.vertices, shape.faces)
    closed = {"watertight": True, "consistentWinding": True}
    sample = wall_thickness(box, closed)
    assert sample["distanceMm"]["min"] == pytest.approx(2.0)
    assert sample["validCount"] == sample["sampleCount"]
    assert sample["assessment"] == "NO_SPECIFIED_THRESHOLD"
    assert wall_thickness(box, closed, 3.0)["assessment"] == "SAMPLES_BELOW_THRESHOLD"
    assert wall_thickness(box, {})["status"] == "NOT_EVALUATED"


def test_only_paired_frozen_regional_truth_is_eligible():
    assert shape_accuracy(None, "unregistered")["status"] == "NOT_EVALUATED"
    from aifix_worker.geometry.pipeline import load_mesh
    from importlib.resources import files

    ref, _ = load_mesh(
        files("aifix_worker.evaluation").joinpath("donor-withheld.glb").read_bytes(),
        "glb",
        "m",
        "Y",
    )
    assert shape_accuracy(ref, "another-scan")["status"] == "NOT_EVALUATED"
    assert shape_accuracy(ref, next(iter(DONOR_INPUTS)))["worstP95Mm"] < 1e-6
