import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bindServerModel, buildLocalModel, parseModelFile, releaseServerModel } from './localModels';

const sourceObj = 'v 0 0 0\nv 100 0 0\nv 100 100 0\nv 0 100 0\nf 1 2 3\nf 1 3 4\n';
const candidateObj = sourceObj + 'v 120 50 0\nf 2 5 3\n';
const patchObj = 'v 100 0 0\nv 120 50 0\nv 100 100 0\nf 1 2 3\n';

test('server input/candidate/patch share the input scale and retain actual different geometry', async () => {
  const source = await parseModelFile(new File([sourceObj], 'source.obj'));
  const candidate = await parseModelFile(new File([candidateObj], 'candidate.obj'));
  const patch = await parseModelFile(new File([patchObj], 'patch.obj'));
  const referenceBounds = { min: [0, 0, 0], max: [100, 100, 0] };
  bindServerModel('test-server-input', { modelId: source.id, referenceBounds });
  bindServerModel('test-server-candidate', { modelId: candidate.id, patchModelId: patch.id, referenceBounds });
  const input = buildLocalModel('test-server-input')!, repaired = buildLocalModel('test-server-candidate')!;
  try {
    const inputSize = new THREE.Box3().setFromObject(input.root).getSize(new THREE.Vector3());
    const candidateSize = new THREE.Box3().setFromObject(repaired.root).getSize(new THREE.Vector3());
    assert.ok(Math.abs(inputSize.x - 4) < 1e-6);
    assert.ok(Math.abs(candidateSize.x - 4.8) < 1e-6, 'candidate must not autoscale back to input size');
    assert.equal(repaired.patchGroup.children.length, 1);
    assert.equal(repaired.patchMaterials.length, 1);
    assert.equal(input.patchGroup.children.length, 0);
    assert.equal(source.faceCount, 2);
    assert.equal(candidate.faceCount, 3);
    assert.equal(patch.faceCount, 1);
  } finally {
    input.dispose(); repaired.dispose();
    releaseServerModel('test-server-input', [source.id]);
    releaseServerModel('test-server-candidate', [candidate.id, patch.id]);
  }
  assert.equal(buildLocalModel('test-server-input'), null);
  assert.equal(buildLocalModel('test-server-candidate'), null);
});

test('server boundary is constructed from the selected real loop, not demo boundary counts', async () => {
  const source = await parseModelFile(new File([sourceObj], 'source.obj'));
  bindServerModel('test-server-boundary', { modelId: source.id,
    boundaryPoints: [[0, 0, 0], [100, 0, 0], [100, 100, 0], [0, 100, 0]] });
  const model = buildLocalModel('test-server-boundary')!;
  try {
    assert.equal(model.boundaryGroup.children.length, 1);
    assert.equal(model.interactables.length, 1);
    const bounds = new THREE.Box3().setFromObject(model.boundaryGroup).getSize(new THREE.Vector3());
    assert.ok(bounds.x > 0 && bounds.y > 0);
  } finally { model.dispose(); releaseServerModel('test-server-boundary', [source.id]); }
});

test('metre-coordinate preview and millimetre patch use the same canonical frame exactly once', async () => {
  const preview = await parseModelFile(new File([
    'v 0 0 0\nv .1 0 0\nv .1 .1 0\nv 0 .1 0\nf 1 2 3\nf 1 3 4\n',
  ], 'preview.obj'));
  const patch = await parseModelFile(new File([patchObj], 'patch.obj'));
  bindServerModel('test-unit-frame', { modelId: preview.id, patchModelId: patch.id,
    coordinateScale: 1000, referenceBounds: { min: [0, 0, 0], max: [100, 100, 0] } });
  const model = buildLocalModel('test-unit-frame')!;
  try {
    model.root.updateMatrixWorld(true);
    const observed = new THREE.Box3().setFromObject(model.observedGroup);
    const added = new THREE.Box3().setFromObject(model.patchGroup);
    assert.ok(Math.abs(observed.max.x - added.min.x) < 1e-6, 'patch must begin at the actual input edge');
    assert.ok(Math.abs(observed.getSize(new THREE.Vector3()).x - 4) < 1e-6);
  } finally { model.dispose(); releaseServerModel('test-unit-frame', [preview.id, patch.id]); }
});
