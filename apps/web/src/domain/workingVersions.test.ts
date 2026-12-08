import test from 'node:test';
import assert from 'node:assert/strict';
import { rebaseWorkingVersionDraft, workingSourceEligible, workingVersionRequest } from './workingVersions';
import type { AssetVersion } from '../features/production/types';
import type { WorkingVersionDraft } from '../features/studio/workingVersionTypes';

const draft: WorkingVersionDraft = { operation: 'PREPROCESS', sourceVersionId: 'input', expectedCurrentVersionId: 'current',
  requestId: '9ac5b124-1810-4d7d-985c-540c207e08cb', keepLargestComponent: false, repairWinding: true,
  smoothingIterations: '0', smoothingLambda: '0.25', targetFaces: '' };
const input: AssetVersion = { id: 'input', kind: 'CANONICAL', status: 'READY', files: [] };
test('preprocessing serializes explicit bounded parameters without changing the source identity', () => {
  assert.deepEqual(workingVersionRequest(draft, [input]), {
    sourceVersionId: 'input', expectedCurrentVersionId: 'current', requestId: draft.requestId, operation: 'PREPROCESS',
    preprocessing: { keepLargestComponent: false, repairWinding: true, smoothingIterations: 0, smoothingLambda: .25 },
  });
  const result = workingVersionRequest({ ...draft, operation: 'RESTORE_INPUT' }, [input]);
  assert.equal(result.preprocessing, undefined);
  assert.equal(result.expectedCurrentVersionId, 'current');
});
test('preprocessing rejects invalid limits, no-op selection and stale or ineligible sources', () => {
  for (const patch of [{ smoothingIterations: '6' }, { smoothingIterations: '-1' }, { smoothingIterations: '.5' },
    { smoothingIterations: '' }, { smoothingLambda: 'NaN' }, { smoothingLambda: '.51' }, { targetFaces: '3' }, { targetFaces: '500001' },
    { sourceVersionId: 'missing' }, { expectedCurrentVersionId: '' }, { repairWinding: false }]) {
    assert.throws(() => workingVersionRequest({ ...draft, ...patch }, [input]));
  }
  assert.throws(() => workingVersionRequest(draft, [{ ...input, status: 'ANALYZING' }]));
});
test('only passed ready or adopted candidates can become another repair input', () => {
  const candidate = { ...input, kind: 'CANDIDATE' as const, quality: { checksPassed: true } as AssetVersion['quality'] };
  assert.equal(workingSourceEligible(candidate, 'CONTINUE_REPAIR'), true);
  assert.equal(workingSourceEligible({ ...candidate, status: 'ADOPTED' }, 'PREPROCESS'), true);
  assert.equal(workingSourceEligible({ ...candidate, status: 'REJECTED' }, 'CONTINUE_REPAIR'), false);
  assert.equal(workingSourceEligible(candidate, 'RESTORE_INPUT'), false);
  assert.equal(workingSourceEligible({ ...candidate, quality: null }, 'CONTINUE_REPAIR'), false);
  assert.equal(workingSourceEligible(input, 'CONTINUE_REPAIR'), false);
});
test('plain retry keeps its identity, but explicit 409 recovery creates a new request for the latest input', () => {
  const before = { ...draft, smoothingIterations: '2', targetFaces: '200' };
  const first = workingVersionRequest(before, [input]);
  assert.deepEqual(workingVersionRequest(before, [input]), first);
  const rebased = rebaseWorkingVersionDraft(before, 'latest-input');
  assert.notEqual(rebased.requestId, first.requestId);
  assert.equal(rebased.expectedCurrentVersionId, 'latest-input');
  assert.equal(rebased.sourceVersionId, before.sourceVersionId);
  assert.deepEqual(workingVersionRequest(rebased, [input]).preprocessing, first.preprocessing);
  assert.equal(before.expectedCurrentVersionId, 'current');
  assert.equal(before.requestId, first.requestId);
  assert.throws(() => rebaseWorkingVersionDraft(before, ''), /最新输入版本/);
});

test('feature preparation and axis changes are explicit and bounded independently of smoothing', () => {
  const result = workingVersionRequest({ ...draft, repairWinding: false, denoiseIterations: '3',
    maxDisplacementMm: '.05', featureAngleDegrees: '25', rotationX: '90' }, [input]);
  assert.equal(result.preprocessing?.denoiseIterations, 3);
  assert.deepEqual(result.preprocessing?.rotationDegrees, [90, 0, 0]);
  assert.equal(result.preprocessing?.maxDisplacementMm, .05);
  for (const patch of [{ denoiseIterations: '.5' }, { denoiseIterations: '6' },
    { maxDisplacementMm: 'NaN' }, { rotationZ: '181' }, { rotationX: '' }]) {
    assert.throws(() => workingVersionRequest({ ...draft, ...patch }, [input]));
  }
});
