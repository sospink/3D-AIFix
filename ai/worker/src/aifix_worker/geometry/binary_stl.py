"""Bounded binary STL decoding with exact vertex welding in source order."""
import struct

import numpy as np


BLOCK_FACES = 16_384
RECORD_DTYPE = np.dtype({
    'names': ['vertices'], 'formats': [('<f4', (3, 3))], 'offsets': [12], 'itemsize': 50,
})


def binary_face_count(raw, max_faces):
    if len(raw) < 84:
        return None
    count = struct.unpack_from('<I', raw, 80)[0]
    length_matches = 84 + count * 50 == len(raw)
    if not length_matches and raw[:80].lstrip().lower().startswith(b'solid'):
        return None
    if count > max_faces:
        raise ValueError('MODEL_COMPLEXITY_LIMIT')
    if not length_matches:
        raise ValueError('INVALID_BINARY_STL_LENGTH')
    if count == 0:
        raise ValueError('EMPTY_MODEL')
    return count


def decode_binary_stl(raw, count, max_vertices):
    records = np.frombuffer(raw, dtype=RECORD_DTYPE, count=count, offset=84)
    vertex_ids = {}
    faces = np.empty((count, 3), dtype=np.int32)
    vertex_blocks = []
    for start in range(0, count, BLOCK_FACES):
        block = records[start:start + BLOCK_FACES]
        points = block['vertices'].copy(order='C').reshape(-1, 3)
        if not np.isfinite(points).all():
            raise ValueError('INVALID_VERTEX_OR_INDEX')
        points[points == 0] = 0  # IEEE -0 and +0 represent the same coordinate.
        keys = points.view('V12').ravel()
        _, first, inverse = np.unique(keys, return_index=True, return_inverse=True)
        block_ids = np.empty(len(first), dtype=np.int32)
        new_rows = []
        for local_id in np.argsort(first):
            row = first[local_id]
            key = keys[row].tobytes()
            index = vertex_ids.get(key)
            if index is None:
                index = len(vertex_ids)
                if index >= max_vertices:
                    raise ValueError('MODEL_COMPLEXITY_LIMIT')
                vertex_ids[key] = index
                new_rows.append(row)
            block_ids[local_id] = index
        faces[start:start + len(block)] = block_ids[inverse].reshape(-1, 3)
        if new_rows:
            vertex_blocks.append(points[new_rows])
    return np.concatenate(vertex_blocks), faces
