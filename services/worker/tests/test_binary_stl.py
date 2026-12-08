import struct

import numpy as np
import pytest

from aifix_worker.geometry import binary_stl
from aifix_worker.geometry.pipeline import load_mesh


def stl_bytes(triangles):
    records = np.zeros(len(triangles), dtype=binary_stl.RECORD_DTYPE)
    records['vertices'] = triangles
    return b'solid binary'.ljust(80, b'\0') + struct.pack('<I', len(records)) + records.tobytes()


def test_exact_cross_block_vertices_preserve_order_and_close_distinct_positions(monkeypatch):
    monkeypatch.setattr(binary_stl, 'BLOCK_FACES', 1)
    near_one = np.nextafter(np.float32(1), np.float32(2))
    triangles = np.array([[[0, 0, 0], [1, 0, 0], [0, 1, 0]],
                          [[0, 1, 0], [1, -0., 0], [near_one, 0, 0]]], dtype=np.float32)
    mesh, meta = load_mesh(stl_bytes(triangles), 'stl', 'mm', 'Y')
    np.testing.assert_array_equal(mesh.faces, [[0, 1, 2], [2, 1, 3]])
    np.testing.assert_array_equal(mesh.vertices[mesh.faces], triangles)
    assert meta['exactDuplicateVerticesMerged'] == 2


def test_unique_vertex_budget_counts_across_blocks(monkeypatch):
    monkeypatch.setattr(binary_stl, 'BLOCK_FACES', 1)
    import aifix_worker.geometry.pipeline as pipeline
    monkeypatch.setattr(pipeline, 'MAX_DENSE_VERTICES', 5)
    raw = stl_bytes(np.arange(18).reshape(2, 3, 3))
    with pytest.raises(ValueError, match='MODEL_COMPLEXITY_LIMIT'):
        load_mesh(raw, 'stl', 'mm', 'Y')
