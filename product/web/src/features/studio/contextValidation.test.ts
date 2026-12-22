import test from 'node:test';
import assert from 'node:assert/strict';
import { contextDraftDirty, contextForView, discardContextDraft, historicalContextSnapshot, referenceContentPath, validateReference, validateSelections } from './contextValidation';
import type { RepairContextBundle, RepairContextDraft } from './contextTypes';

test('one measured loop cannot be both a repair target and a functional opening', () => {
  assert.throws(() => validateSelections([{ boundaryLoopId: 'B001', role: 'REPAIR', note: '' }, { boundaryLoopId: 'B001', role: 'OPENING', note: '' }], ['B001']));
  assert.throws(() => validateSelections([{ boundaryLoopId: 'foreign-loop', role: 'REPAIR', note: '' }], ['B001']));
  assert.doesNotThrow(() => validateSelections([{ boundaryLoopId: 'B001', role: 'OPENING', name: '人工标注杯口', note: '保持开放' }], ['B001']));
});
test('dimensions are finite positive manual references and image uploads enforce format and size', () => {
  assert.throws(() => validateReference({ kind: 'DIMENSION', title: '直径', description: '', dimensions: [{ label: '外径', value: NaN, unit: 'mm' }] }));
  assert.throws(() => validateReference({ kind: 'DIMENSION', title: '直径', description: '', dimensions: [{ label: '外径', value: -1, unit: 'mm' }] }));
  assert.throws(() => validateReference({ kind: 'IMAGE', title: '参考图', description: '' }, new File(['data'], 'x.svg', { type: 'image/svg+xml' })));
  assert.throws(() => validateReference({ kind: 'IMAGE', title: '参考图', description: '' }, new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'x.png', { type: 'image/png' })));
  assert.doesNotThrow(() => validateReference({ kind: 'IMAGE', title: '参考图', description: '' }, undefined, true));
});
test('reference preview and download remain on the authorized content path', () => {
  const path = '/api/v1/assets/a/versions/v/references/r/content';
  assert.equal(referenceContentPath(path, 'http://localhost:3000', true), path + '?download=true');
  assert.throws(() => referenceContentPath('https://other.test' + path, 'http://localhost:3000'));
  assert.throws(() => referenceContentPath('/api/v1/users', 'http://localhost:3000'));
});
test('historical views require their immutable plan context and never borrow current references', () => {
  const current: RepairContextBundle = { assetVersionId: 'v1', revision: 3, selectionContext: { assetVersionId: 'v1', revision: 3, selections: [], preserveObservedGeometry: true, protectionNote: 'later', source: 'USER_PROVIDED' }, references: [], readOnly: false };
  assert.equal(contextForView(true, current), null);
  const snapshot = { ...current, revision: 1, selectionContext: { ...current.selectionContext, revision: 1, protectionNote: 'frozen' } };
  const historical = contextForView(true, current, snapshot);
  assert.equal(historical?.readOnly, true);
  assert.equal(historical?.revision, 1);
  assert.equal(historical?.selectionContext.protectionNote, 'frozen');
  assert.equal(contextForView(false, current), current);
});
test('a candidate with a missing associated plan cannot use a newer plan from its historical input', () => {
  const wrongInputPlan = { assetVersionId: 'old-input', revision: 9 } as RepairContextBundle;
  assert.equal(historicalContextSnapshot('CANDIDATE', undefined, wrongInputPlan), undefined);
  assert.equal(contextForView(true, null, historicalContextSnapshot('CANDIDATE', undefined, wrongInputPlan)), null);
});
test('discarding a local draft restores server values even when the server revision is unchanged', () => {
  const bundle: RepairContextBundle = { assetVersionId: 'v1', revision: 3, selectionContext: { assetVersionId: 'v1', revision: 3, selections: [], preserveObservedGeometry: true, protectionNote: 'server', source: 'USER_PROVIDED' }, references: [], readOnly: false };
  const draft: RepairContextDraft = { assetVersionId: 'v1', baseRevision: 3, selections: [], protectionNote: 'unsaved' };
  const drafts = { v1: draft, v2: { ...draft, assetVersionId: 'v2' } };
  assert.equal(contextDraftDirty(bundle, drafts.v1), true);
  const reloaded = discardContextDraft(drafts, 'v1');
  assert.equal(contextDraftDirty(bundle, reloaded.v1), false);
  assert.equal(bundle.revision, 3);
  assert.equal(reloaded.v2, drafts.v2);
  assert.equal(drafts.v1, draft);
});
