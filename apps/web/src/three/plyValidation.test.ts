import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePlyMesh } from './plyValidation';
import { parseModelFile, releaseServerModel } from './localModels';
const header = (format = 'ascii', faces = 1, extra = '') => `ply\nformat ${format} 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nelement face ${faces}\nproperty list uchar int vertex_indices\n${extra}end_header\n`;
const coords = '0 0 0\n1 0 0\n1 1 0\n0 1 0\n';
const ascii = (body = coords + '4 0 1 2 3\n', head = header()) => new TextEncoder().encode(head + body).buffer;
test('PLY preview parses actual mesh quads and matches the Worker triangulation count', async () => {
  const path = new URL('../../../../tests/fixtures/models/ply-open-box-ascii.ply', import.meta.url);
  const bytes = readFileSync(path);
  const file = new File([bytes], 'open-box.ply');
  const model = await parseModelFile(file);
  assert.equal(model.format, 'ply'); assert.equal(model.faceCount, 10); assert.equal(model.vertexCount, 8);
  releaseServerModel('', [model.id]);
});
test('PLY ASCII and both binary endian encodings describe the same finite mesh', () => {
  assert.deepEqual(validatePlyMesh(ascii()), { vertexCount: 4, faceCount: 2 });
  for (const little of [true, false]) {
    const head = new TextEncoder().encode(header(little ? 'binary_little_endian' : 'binary_big_endian'));
    const bytes = new Uint8Array(head.byteLength + 48 + 17); bytes.set(head);
    const view = new DataView(bytes.buffer); let offset = head.byteLength;
    for (const value of [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]) { view.setFloat32(offset, value, little); offset += 4; }
    view.setUint8(offset++, 4);
    for (let index = 0; index < 4; index++) { view.setInt32(offset, index, little); offset += 4; }
    assert.deepEqual(validatePlyMesh(bytes.buffer), { vertexCount: 4, faceCount: 2 });
    assert.throws(() => validatePlyMesh(bytes.buffer.slice(0, -1)), /截断/);
  }
});
test('PLY refuses point clouds, skipped polygons, malformed indices and ambiguous quads instead of inventing faces', () => {
  assert.throws(() => validatePlyMesh(ascii(coords, header().replace('element face 1', 'element face 0'))), /纯点云/);
  assert.throws(() => validatePlyMesh(ascii(coords + '5 0 1 2 3 0\n')), /只支持三角面/);
  assert.throws(() => validatePlyMesh(ascii(coords + '3 0 1 9\n')), /越界/);
  assert.throws(() => validatePlyMesh(ascii('0 0 0\n1 0 0\n.2 .2 0\n0 1 0\n4 0 1 2 3\n')), /凹陷/);
  assert.throws(() => validatePlyMesh(ascii(coords.replace('0 1 0\n', '0 1 .1\n') + '4 0 1 2 3\n')), /不共面/);
  assert.throws(() => validatePlyMesh(ascii(coords + '4 0 1 1 3\n')), /退化/);
  assert.throws(() => validatePlyMesh(ascii(coords.replace('1 0 0\n', 'NaN 0 0\n') + '3 0 1 2\n')), /无效属性/);
});
test('PLY header and body limits reject resource amplification and unexpected trailing data', () => {
  assert.throws(() => validatePlyMesh(ascii(undefined, header().replace('vertex 4', 'vertex 999999999999'))), /上限/);
  assert.throws(() => validatePlyMesh(ascii(undefined, header().replace('property float x', 'property list uchar float x'))), /只支持面的/);
  assert.throws(() => validatePlyMesh(ascii(coords + '4 0 1 2 3\nunexpected\n')), /额外数据/);
  assert.throws(() => validatePlyMesh(ascii(undefined, header().replace('property float x', 'property float x\nproperty float x'))), /重复属性/);
  assert.throws(() => validatePlyMesh(new TextEncoder().encode('ply\n' + 'comment '.repeat(40000)).buffer), /256KiB/);
});
