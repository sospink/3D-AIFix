import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { extractPatch } from '../../three/repairMotion/choreography';
import type { AssetVersion, BoundaryLoop, ModelFile, QualityReport } from '../production/types';
import { playbackResult, playbackSources, progressCaption } from './repairPlaybackData';

function file(id: string, role: string): ModelFile {
  return { id, role, format: 'glb', byteSize: 1000, name: id + '.glb', contentUrl: '', sha256: '' };
}
const quality: QualityReport = {
  kind: 'MESH_QUALITY',
  strategy: 'multi_boundary_patch_v1',
  before: { faceCount: 1 },
  after: { faceCount: 2 },
  observedFacesPreserved: true,
  observedVerticesMaxDeltaMm: 0,
  patchFaceCount: 1,
  checks: [],
  hasGroundTruth: false,
  shapeAccuracy: 'NOT_EVALUATED',
  requiresHumanReview: true,
  multiBoundaryPatch: {
    removedDegenerateFaceCount: 0,
    allVerticesPreserved: true,
    checksPassed: true,
    retainedFacesPreserved: true,
    closedBoundaryLoopIds: ['B001'],
    preservedOpeningIds: ['B002'],
    perLoop: [{ boundaryLoopId: 'B001', addedFaces: 1 }],
  },
};

test('replay uses the full authorized candidate from the requested job, never a preview or another attempt', () => {
  const result: AssetVersion = {
    id: 'result',
    kind: 'CANDIDATE',
    sourceVersionId: 'fit',
    taskId: 'job',
    status: 'ADOPTED',
    files: [file('lite', 'preview'), file('full', 'candidate')],
    quality,
  };
  assert.equal(playbackResult(result, 'job', 'fit')?.file.id, 'full');
  assert.equal(playbackResult(result, 'other', 'fit'), undefined);
  assert.equal(playbackResult(result, 'job', 'elsewhere'), undefined);
  assert.equal(playbackResult({ ...result, files: [result.files[0]] }, 'job', 'fit'), undefined);
  assert.equal(playbackSources({ ...result, kind: 'CANONICAL' }, [result]), undefined);
});

test('the magnifier excludes protected holes, and changed vertices or face order block reconstruction', () => {
  const before = new THREE.BufferGeometry();
  before.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
  before.setIndex([0, 1, 2]);
  const after = before.clone();
  after.setIndex([0, 1, 2, 0, 2, 3]);
  const loop: BoundaryLoop = {
    id: 'B001',
    vertexIndices: [0, 2, 3],
    points: [
      [0, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
    edgeCount: 3,
    center: [0.33, 0.67, 0],
    perimeterMm: 3.41,
    planarityResidualMm: 0,
  };
  const detail = extractPatch(before, after, quality, [{ ...loop, id: 'B002' }, loop]);
  assert.equal(detail.id, 'B001');
  assert.deepEqual(detail.coords, loop.points);
  after.setIndex([0, 1, 2, 1, 2, 3]);
  assert.throws(() => extractPatch(before, after, quality, [loop]), /不属于/);
  after.setIndex([0, 2, 1, 0, 2, 3]);
  assert.throws(() => extractPatch(before, after, quality, [loop]), /面序/);
  after.setIndex([0, 1, 2, 0, 2, 3]);
  after.attributes.position.setY(2, 5);
  assert.throws(() => extractPatch(before, after, quality, [loop]), /顶点/);
});

test('the task state takes precedence over animation time and the last successful hole', () => {
  const job = { id: 't', status: 'RUNNING', repairStage: 'PATCHING', repairedLoops: 3, repairLoopTotal: 5 };
  assert.equal(progressCaption(job), '局部补面 · 3 / 5');
  assert.equal(progressCaption({ ...job, repairStage: 'CHECKING', repairedLoops: 5 }), '检查接缝 · 5 / 5');
  assert.equal(progressCaption({ ...job, status: 'CANCEL_REQUESTED' }), '正在取消');
  assert.equal(progressCaption({ ...job, status: 'QUEUED' }), '等待计算节点');
  assert.equal(progressCaption({ ...job, repairStage: null }), '本地计算中');
});
