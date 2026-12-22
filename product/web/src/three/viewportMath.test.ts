import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePenHolderRimY,
  computeSpatialCalloutLayout,
  getRegionAnchorWorldPoint,
  isCompactViewportHeight,
  projectAxesFromQuaternion,
  resolveWorkbenchVisualState,
} from './viewportMath';

test('computePenHolderRimY keeps full height outside defect arc and dips inside', () => {
  const fullH = 4.0;
  const start = 0.35;
  const end = 1.35;
  const depth = 1.05;

  assert.equal(computePenHolderRimY(0.1, fullH, start, end, depth), fullH);
  assert.equal(computePenHolderRimY(2.5, fullH, start, end, depth), fullH);

  const midY = computePenHolderRimY((start + end) / 2, fullH, start, end, depth);
  assert.ok(midY < fullH - 0.7, `expected significant dip at mid-arc, got ${midY}`);
  assert.ok(midY > fullH - depth * 1.1, `dip should stay within bounds, got ${midY}`);
});

test('projectAxesFromQuaternion maps identity camera orientation cleanly', () => {
  const projected = projectAxesFromQuaternion(0, 0, 0, 1);
  const byAxis = Object.fromEntries(projected.map((p) => [p.axis, p]));
  assert.equal(Math.round(byAxis.X.x), 1);
  assert.equal(Math.round(byAxis.Y.y), -1); // +Y points upward on screen (-SVG y)
  assert.equal(Math.round(byAxis.Z.z), 1);
});

test('isCompactViewportHeight distinguishes 1512x740 from 1440x900', () => {
  assert.equal(isCompactViewportHeight(740), true);
  assert.equal(isCompactViewportHeight(780), true);
  assert.equal(isCompactViewportHeight(900), false);
});

test('getRegionAnchorWorldPoint returns distinct 3D anchors per region', () => {
  const r01 = getRegionAnchorWorldPoint('HOLDER-002', 'R-01');
  const o01 = getRegionAnchorWorldPoint('HOLDER-002', 'O-01');
  const f01 = getRegionAnchorWorldPoint('HOLDER-002', 'F-01');
  assert.ok(r01[1] > 2.5 && r01[1] < 4.0);
  assert.ok(o01[1] > 3.9);
  assert.ok(f01[1] < 0.5);
});

test('computeSpatialCalloutLayout keeps callout inside viewport bounds and away from bottom toolbar', () => {
  const layout = computeSpatialCalloutLayout(540, 260, 1048, 824);
  assert.ok(layout.boxLeft >= 540 + 108);
  assert.ok(layout.boxLeft + 170 <= 1048);
  assert.ok(layout.boxTop >= 76 && layout.boxTop <= 824 - 168);
  assert.equal(layout.connectorRightX, 1048);

  const floatingLayout = computeSpatialCalloutLayout(640, 320, 1440, 740, 368);
  assert.ok(floatingLayout.boxLeft + 170 <= 1440 - 368);
  assert.equal(floatingLayout.connectorRightX, 1440 - 368);
});

test('resolveWorkbenchVisualState maps v01, v02, p03, and v03 cleanly', () => {
  const v01 = resolveWorkbenchVisualState('v01', 62, false);
  assert.equal(v01.showPatch, false);
  assert.equal(v01.showBoundary, false);

  const v02 = resolveWorkbenchVisualState('v02', 62, false);
  assert.equal(v02.showPatch, false);
  assert.equal(v02.showBoundary, true);

  const p03 = resolveWorkbenchVisualState('p03', 62, false);
  assert.equal(p03.showPatch, true);
  assert.equal(p03.showBoundary, true);
  assert.equal(p03.viewportModeTag, '方案预览 · p03');

  const v03 = resolveWorkbenchVisualState('v03', 62, false);
  assert.equal(v03.showPatch, true);
  assert.equal(v03.showBoundary, false);
  assert.equal(v03.isCandidateView, true);
  assert.ok(v03.effectivePatchOpacity >= 0.88);
});
