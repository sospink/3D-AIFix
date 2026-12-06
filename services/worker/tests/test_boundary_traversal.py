"""Boundary traversal must preserve IDs even with many disconnected parts."""
import numpy as np
import pytest

from aifix_worker.geometry.mesh_core import Mesh, boundary_loops, oriented_boundary_edges


def original_loop_order(mesh):
    """Small, frozen reference implementation for previously persisted IDs."""
    outgoing = {int(a): int(b) for a, b in oriented_boundary_edges(mesh)}
    result = []
    while outgoing:
        start = next(iter(outgoing))
        current, loop = start, []
        while True:
            loop.append(current)
            current = outgoing.pop(current)
            if current == start:
                break
        result.append(loop)
    return result


def test_disconnected_parts_preserve_exact_boundary_order_and_orientation():
    rng = np.random.default_rng(241206)
    # Vertex numbering and face order deliberately differ. A sorted traversal
    # would change the boundary IDs referenced by saved selections and plans.
    faces = rng.permutation(900).reshape(-1, 3)
    rng.shuffle(faces)
    mesh = Mesh(rng.normal(size=(900, 3)), faces)
    assert [loop.tolist() for loop in boundary_loops(mesh)] == original_loop_order(mesh)


def test_many_small_boundaries_do_not_change_mesh_or_lose_components():
    count = 12_000
    faces = np.arange(count * 3).reshape(-1, 3)
    mesh = Mesh(np.zeros((count * 3, 3)), faces.copy())
    loops = boundary_loops(mesh)
    assert len(loops) == count
    assert all(np.array_equal(loop, faces[index]) for index, loop in enumerate(loops))
    assert np.array_equal(mesh.faces, faces)
    assert np.count_nonzero(mesh.vertices) == 0


@pytest.mark.parametrize("edges,message", [
    ([(0, 1), (0, 2)], "Branched"),
    ([(0, 1), (1, 2)], "Open boundary chain"),
    ([(0, 1), (1, 2), (2, 1)], "Open boundary chain"),
])
def test_invalid_boundary_still_refuses_automatic_repair(monkeypatch, edges, message):
    monkeypatch.setattr(
        "aifix_worker.geometry.mesh_core.oriented_boundary_edges",
        lambda mesh: np.asarray(edges, dtype=np.int64),
    )
    with pytest.raises(ValueError, match=message):
        boundary_loops(Mesh(np.zeros((3, 3)), np.empty((0, 3), dtype=np.int64)))
