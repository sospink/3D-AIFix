import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { geometryPreservationPassed } from '../analysis/analysisDiagnostics';
import { ActualQualityEvidence } from './StudioPage';
import type { QualityReport } from '../production/types';

const cleanup: QualityReport = {
  kind: 'MESH_QUALITY', strategy: 'topology_cleanup_v1',
  before: { nonManifoldEdgeCount: 2, boundaryEdgeCount: 0 },
  after: { nonManifoldEdgeCount: 0, boundaryEdgeCount: 0 },
  observedFacesPreserved: false, observedVerticesMaxDeltaMm: 0, patchFaceCount: 0,
  topologyCleanup: { removedFaceCount: 3, retainedFacesPreserved: true, allVerticesPreserved: true, checksPassed: true },
  hasGroundTruth: false, shapeAccuracy: 'NOT_EVALUATED', requiresHumanReview: true, checks: [], checksPassed: true,
};

test('mesh-level removal is evaluated using measured preservation of retained faces and vertices', () => {
  assert.ok(geometryPreservationPassed(cleanup));
  assert.ok(!geometryPreservationPassed({ ...cleanup, observedVerticesMaxDeltaMm: 0.1 }));
  assert.ok(!geometryPreservationPassed({ ...cleanup, topologyCleanup: undefined }));
  assert.ok(!geometryPreservationPassed({ ...cleanup, strategy: 'planar_patch_v1' }));
  const html = renderToStaticMarkup(<ActualQualityEvidence quality={cleanup} />);
  assert.match(html, /清理的退化面/);
  assert.match(html, /非流形边/);
  assert.doesNotMatch(html, /新增补片|原始面保留/);
});

test('a multi-loop candidate must include closed loop evidence, new faces and zero measured displacement', () => {
  const quality: QualityReport = { ...cleanup, strategy: 'multi_boundary_patch_v1', patchFaceCount: 25,
    localPatchQuality: { localIntersection: { status: 'PASS', testedPairCount: 25, intersectionCount: 0 },
      perLoop: [{ boundaryLoopId: 'B001' }, { boundaryLoopId: 'B002' }] },
    multiBoundaryPatch: { checksPassed: true, retainedFacesPreserved: true, allVerticesPreserved: true,
      closedBoundaryLoopIds: ['B001', 'B002'], removedDegenerateFaceCount: 3 } };
  assert.equal(geometryPreservationPassed(quality), true);
  assert.equal(geometryPreservationPassed({ ...quality, patchFaceCount: 0 }), false);
  assert.equal(geometryPreservationPassed({ ...quality, observedVerticesMaxDeltaMm: 0.01 }), false);
  const html = renderToStaticMarkup(<ActualQualityEvidence quality={quality} />);
  assert.match(html, /B001、B002/);
  assert.match(html, /新增补片/);
  assert.match(html, /B001 接缝法向夹角 P95/);
});
