import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_ASSETS, INITIAL_IMPORT_STATE, INITIAL_RUN } from '../test-fixtures/workbench';
import { canAdopt, canCreateAsset, canExecute, canReview, completeDemoRun,
  normalizedBounds, planFingerprint, isPlanCurrent, readRoute } from './workflow';
import type { Asset } from '../types';

function validAsset(): Asset {
  const asset = structuredClone(INITIAL_ASSETS[0]);
  return { ...asset, planSnapshot: planFingerprint(asset), candidateReady: false };
}
test('selecting a candidate cannot create a result or bypass unconfirmed assumptions', () => {
  const asset = { ...validAsset(), assumptionConfirmed: false };
  assert.equal(canExecute(asset), false);
  assert.equal(canReview(asset), false);
  assert.equal(canAdopt(asset), false);
});
test('candidate must match input and plan; rejected and archived candidates cannot be adopted', () => {
  const asset = validAsset();
  const ready = { ...asset, candidateReady: true, candidateInputVersion: asset.version,
    candidatePlanSnapshot: asset.planSnapshot };
  assert.equal(canAdopt(ready), true);
  assert.equal(canAdopt({ ...ready, version: 'new-version' }), false);
  assert.equal(canAdopt({ ...ready, candidatePlanSnapshot: 'another-plan' }), false);
  assert.equal(canAdopt({ ...ready, status: 'rejected' }), false);
  assert.equal(canAdopt({ ...ready, isArchived: true }), false);
  assert.equal(canAdopt({ ...ready, demoFailure: true }), false);
});
test('editing a goal or reference keeps its plan stale independently of navigation state', () => {
  const asset = validAsset();
  assert.equal(isPlanCurrent(asset), true);
  const edited = { ...asset, repairGoal: 'Keep another physical dimension' };
  assert.equal(isPlanCurrent(edited), false);
  assert.equal(canExecute(edited), false);
  const other = validAsset();
  assert.equal(isPlanCurrent(other), true);
  assert.equal(isPlanCurrent(edited), false);
  assert.equal(isPlanCurrent({ ...asset, references: [] }), false);
});
test('run completion rejects wrong asset, changed inputs, cancelled runs and stale plans', () => {
  const asset = validAsset();
  const run = { ...INITIAL_RUN, isDemo: true, planSnapshot: asset.planSnapshot };
  assert.ok(completeDemoRun(asset, run)?.candidateReady);
  assert.equal(completeDemoRun({ ...asset, id: 'WEIGHT-003' }, run), null);
  assert.equal(completeDemoRun({ ...asset, version: 'v99' }, run), null);
  assert.equal(completeDemoRun(asset, { ...run, status: 'cancelled' }), null);
  assert.equal(completeDemoRun({ ...asset, repairGoal: 'Changed' }, run), null);
});
test('centimetre/metre inputs normalize once, including Z-Up axis mapping', () => {
  assert.deepEqual(normalizedBounds({ x: 5.6, y: 8, z: 5.6 }, 'cm', 'Y-Up'), { x: 56, y: 80, z: 56 });
  assert.deepEqual(normalizedBounds({ x: .056, y: .08, z: .056 }, 'm', 'Y-Up'), { x: 56, y: 80, z: 56 });
  assert.deepEqual(normalizedBounds({ x: 5.6, y: 5.6, z: 8 }, 'cm', 'Z-Up'), { x: 56, y: 80, z: 56 });
});
test('empty import and metadata-only entries cannot become assets', () => {
  assert.equal(canCreateAsset(INITIAL_IMPORT_STATE), false);
  assert.equal(canCreateAsset({ ...INITIAL_IMPORT_STATE, assetName: 'fake', unitConfirmed: true,
    files: [{ id: 'fake', role: '主模型', fileName: 'fake.obj', meta: 'ready', status: 'ready' }],
  }), false);
});
test('routing restores page and asset without using selection labels as object identity', () => {
  assert.deepEqual(readRoute('?screen=s09&asset=HOLDER-002&run=demo-123'), {
    screen: 's09', assetId: 'HOLDER-002', runId: 'demo-123',
  });
  assert.equal(readRoute('?screen=invalid').screen, 's08');
});
