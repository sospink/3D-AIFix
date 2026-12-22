import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { IndependentGeometryEvidence } from './IndependentGeometryEvidence';
import type { QualityReport } from '../production/types';

const base: QualityReport = { kind: 'MESH_QUALITY', before: {}, after: {}, observedVerticesMaxDeltaMm: 0,
  observedFacesPreserved: true, patchFaceCount: 3, checks: [], hasGroundTruth: false,
  shapeAccuracy: 'NOT_EVALUATED', requiresHumanReview: true };
function view(fields: Partial<QualityReport>) {
  return renderToStaticMarkup(<IndependentGeometryEvidence quality={{ ...base, ...fields }} />);
}

test('historical absence and exhausted measurement budget do not imply missing reference', () => {
  assert.equal((view({}).match(/报告未记录/g) ?? []).length, 3);
  const plain = view({ independentGeometry: { shapeAccuracy: { status: 'NOT_EVALUATED', reasonCode: 'NO_REGISTERED_WITHHELD_REGION' } } });
  assert.match(plain, /缺少可比对的独立区域/);
  for (const reasonCode of ['FACE_BUDGET', 'DISTANCE_BUDGET', 'WITHHELD_DIGEST_MISMATCH']) {
    const detail = view({ independentGeometry: { shapeAccuracy: { status: 'NOT_EVALUATED', reasonCode } } });
    assert.match(detail, /预算|校验失败/);
    assert.doesNotMatch(detail, /缺少可比对的独立区域/);
  }
});

test('budget exhaustion preserves a known collision and marks the count as a lower bound', () => {
  const partial = { status: 'FAIL', testedPairCount: 19, intersectionCount: 2, allEligiblePairsChecked: false, reasonCode: 'PAIR_BUDGET' } as const;
  assert.match(view({ independentGeometry: { selfIntersection: partial } }), /至少 2 对相交面/);
  assert.doesNotMatch(view({ independentGeometry: { selfIntersection: { ...partial, status: 'INCOMPLETE', intersectionCount: 0 } } }), /检查范围内未发现相交/);
});

test('mesh topology and incomplete threshold samples give distinct actions', () => {
  const absent = view({ after: { nonManifoldEdgeCount: 2, watertight: false }, independentGeometry: { wallThickness: {
    status: 'NOT_EVALUATED', reasonCode: 'REQUIRES_CLOSED_CONSISTENT_MESH' } } });
  assert.match(absent, /网格未封闭、含 2 条非流形边/);
  const partial = view({ independentGeometry: { wallThickness: { status: 'INCOMPLETE', validCount: 11, sampleCount: 12,
    reasonCode: 'NO_OPPOSING_EXIT_FOR_SOME_NORMALS', assessment: 'SAMPLES_BELOW_THRESHOLD', minimumRequiredMm: 1,
    distanceMm: { min: .47, median: .8, p05: .5, p95: 1.1, max: 1.2, mean: .81 } } } });
  assert.match(partial, /低于要求 · 采样最小 0.47 mm/);
  assert.match(partial, /有效采样 11\/12/);
  assert.match(partial, /部分法线未命中/);
});
