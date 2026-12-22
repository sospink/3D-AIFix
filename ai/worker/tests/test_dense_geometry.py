import sys

import numpy as np
import pytest

from aifix_worker.geometry import dense_geometry
from aifix_worker.geometry.mesh_core import Mesh, oriented_boundary_edges, topology
from aifix_worker.geometry.quality import mesh_input_quality
from aifix_worker.geometry.spatial_index import FaceBoundsIndex


def test_packed_topology_matches_original_with_mixed_winding_and_unused_vertices():
    vertices = np.random.default_rng(5).normal(size=(12, 3))
    faces = np.array([[0, 2, 1], [2, 1, 0], [0, 1, 2], [0, 0, 1], [1, 0, 0],
                      [4, 5, 6], [7, 8, 9], [8, 9, 10]])
    mesh = Mesh(vertices, faces)
    assert dense_geometry.topology_stats(mesh) == pytest.approx(topology(mesh))
    np.testing.assert_array_equal(dense_geometry.boundary_edges(mesh), oriented_boundary_edges(mesh))
    expected, actual = mesh_input_quality(mesh), dense_geometry.quality_stats(mesh)
    for key in expected:
        assert actual[key] == expected[key]


def test_dense_components_also_work_in_base_install_without_scipy(monkeypatch):
    monkeypatch.setitem(sys.modules, "scipy.sparse", None)
    assert dense_geometry.component_count(9, np.array([0, 1, 3, 4]),
                                          np.array([2, 2, 5, 5])) == 2


def test_source_index_keeps_large_crossing_triangles_with_distant_centroids(monkeypatch):
    vertices = np.array([[-300, -300, 0], [300, -300, 0], [0, 300, 0],
                         [4, 5, 1], [6, 5, 2], [4, 7, 3]])
    mesh = Mesh(vertices, np.array([[3, 4, 5], [0, 1, 2], [3, 4, 5]]))
    monkeypatch.setattr(FaceBoundsIndex, "block_size", 1)
    assert FaceBoundsIndex(mesh).query(np.array([-1, -1, 0]), np.array([1, 1, 0])).tolist() == [1]
