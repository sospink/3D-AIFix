import test from 'node:test';
import assert from 'node:assert/strict';
import { bindLocalModel, buildLocalModel, parseModelFile, parseUploadPreview, releaseServerModel, validateModelFile } from './localModels';
import { buildRepairModelForAsset } from './modelBuilder';
import { Texture } from 'three';

const obj = 'v 0 0 0\nv 2 0 0\nv 0 3 0\nv 0 0 4\nf 1 3 2\nf 1 2 4\nf 2 3 4\nf 3 1 4\n';
test('real OBJ geometry determines bounds and face count; unknown assets never become pen holders', async () => {
  const meta = await parseModelFile(new File([obj], 'tetrahedron.obj'));
  assert.deepEqual(meta.bounds, { x: 2, y: 3, z: 4 });
  assert.equal(meta.faceCount, 4);
  const preview = buildRepairModelForAsset(meta.id, new Texture());
  assert.ok(preview.observedGroup.children.length);
  preview.dispose();
  bindLocalModel('LOCAL-test', meta.id, 'Y-Up');
  const viaFactory = buildRepairModelForAsset('LOCAL-test', new Texture());
  assert.equal(viaFactory.patchGroup.children.length, 0);
  viaFactory.dispose();
  const built = buildLocalModel('LOCAL-test')!;
  assert.equal(built.patchGroup.children.length, 0);
  assert.equal(built.interactables.length, 0);
  built.dispose();
  const second = buildLocalModel('LOCAL-test')!;
  assert.ok(second.observedGroup.children.length);
  second.dispose();
  assert.throws(() => buildRepairModelForAsset('unknown-id', new Texture()), /模型不存在/);
});
test('empty, unsupported, oversized and malformed models are rejected', async () => {
  assert.throws(() => validateModelFile({ name: 'empty.obj', size: 0 }), /为空/);
  assert.throws(() => validateModelFile({ name: 'not-a-model.txt', size: 20 }), /GLB/);
  assert.throws(() => validateModelFile({ name: 'huge.obj', size: 101 * 1024 * 1024 }), /100 MiB/);
  await assert.rejects(parseModelFile(new File(['# no mesh'], 'bad.obj')), /没有可显示/);
});
test('ASCII STL and self-contained GLB read real geometry', async () => {
  const stl = `solid triangle
facet normal 0 0 1
outer loop
vertex 0 0 0
vertex 2 0 0
vertex 0 3 0
endloop
endfacet
endsolid triangle`;
  const stlMeta = await parseModelFile(new File([stl], 'triangle.stl'));
  assert.equal(stlMeta.faceCount, 1);
  assert.deepEqual(stlMeta.bounds, { x: 2, y: 3, z: 0 });
  const glb = await parseModelFile(triangleFile());
  assert.equal(glb.faceCount, 1);
  assert.deepEqual(glb.bounds, { x: 2, y: 3, z: 0 });
});

function triangleFile(faces = 1, extraUnindexed = false) {
  const indices = new Uint16Array(faces * 3);
  for (let i = 0; i < indices.length; i++) indices[i] = i % 3;
  const binarySize = 36 + Math.ceil(indices.byteLength / 4) * 4;
  const json = JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }], meshes: [{ primitives: [
      { attributes: { POSITION: 0 }, indices: faces > 1 ? 1 : undefined },
      ...(extraUnindexed ? [{ attributes: { POSITION: 0 } }] : []),
    ] }],
    buffers: [{ byteLength: binarySize }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: indices.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3',
      min: [0, 0, 0], max: [2, 3, 0] },
      { bufferView: 1, componentType: 5123, count: indices.length, type: 'SCALAR' }],
  });
  const encoded = new TextEncoder().encode(json);
  const jsonLength = Math.ceil(encoded.length / 4) * 4;
  const buffer = new ArrayBuffer(12 + 8 + jsonLength + 8 + binarySize);
  const data = new DataView(buffer);
  data.setUint32(0, 0x46546c67, true); data.setUint32(4, 2, true);
  data.setUint32(8, buffer.byteLength, true);
  data.setUint32(12, jsonLength, true); data.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(buffer, 20, jsonLength).fill(32);
  new Uint8Array(buffer, 20, encoded.length).set(encoded);
  data.setUint32(20 + jsonLength, binarySize, true);
  data.setUint32(24 + jsonLength, 0x004e4942, true);
  new Float32Array(buffer, 28 + jsonLength, 9).set([0, 0, 0, 2, 0, 0, 0, 3, 0]);
  new Uint16Array(buffer, 28 + jsonLength + 36, indices.length).set(indices);
  return new File([buffer], 'triangle.glb');
}

test('production upload can defer dense indexed GLB without relaxing model previews or accepting broken input', async () => {
  const dense = triangleFile(1_006_795);
  assert.ok(dense.size < 32 * 1024 ** 2);
  await assert.rejects(parseModelFile(dense), /预览上限/);
  assert.equal(await parseUploadPreview(dense), null);
  await assert.rejects(parseUploadPreview(new File(['broken'], 'malformed.glb')));
  assert.equal((await parseUploadPreview(triangleFile()))?.faceCount, 1);
});

test('authorized compact indexed GLBs preserve full geometry, while mixed and over-budget meshes remain bounded', async () => {
  for (const faces of [1_006_795, 1_157_968]) {
    const model = await parseModelFile(triangleFile(faces), 'authorized');
    try {
      assert.equal(model.faceCount, faces);
      assert.deepEqual(model.bounds, { x: 2, y: 3, z: 0 });
    } finally {
      releaseServerModel('', [model.id]);
    }
  }
  await assert.rejects(parseModelFile(triangleFile(1_000_000, true), 'authorized'), /预览上限/);
  await assert.rejects(parseModelFile(triangleFile(1_500_001), 'authorized'), /预览上限/);
});
