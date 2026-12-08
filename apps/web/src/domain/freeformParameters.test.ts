import test from 'node:test';
import assert from 'node:assert/strict';
import { displayedFreeformDraft, freeformDraft, freeformParameters } from './freeformParameters';

test('freeform defaults and model parameters retain physical units and explicit bounds', () => {
  const draft = freeformDraft();
  assert.deepEqual(freeformParameters(draft), { smoothing: .001, maxDeviationMm: .2, targetEdgeMm: 2 });
  const custom = { smoothing: .03, maxDeviationMm: .1, targetEdgeMm: .5 };
  assert.deepEqual(freeformParameters(freeformDraft({ freeform: custom })), custom);
  for (const patch of [{ smoothing: '' }, { smoothing: '-1' }, { maxDeviationMm: 'NaN' },
    { targetEdgeMm: '.1' }, { maxDeviationMm: '3' }]) {
    assert.throws(() => freeformParameters({ ...draft, ...patch }));
  }
});

test('approved and historical plans show frozen execution parameters rather than current draft edits', () => {
  const editing = { smoothing: '.05', maxDeviationMm: '.3', targetEdgeMm: '3' };
  const plan = { status: 'APPROVED', approvedParameters: { freeform: { smoothing: .002, targetEdgeMm: 1 } },
    draft: { parameters: { freeform: { smoothing: .01, targetEdgeMm: 2 } } } };
  assert.equal(displayedFreeformDraft(plan, editing).smoothing, '0.002');
  assert.equal(displayedFreeformDraft(plan, editing).targetEdgeMm, '1');
  assert.equal(displayedFreeformDraft({ ...plan, status: 'DRAFT' }, editing), editing);
  assert.equal(displayedFreeformDraft({ status: 'DRAFT', draft: plan.draft }).targetEdgeMm, '2');
});
