import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { RepairContextPanel, type RepairContextBinding } from './RepairContextPanel';
import type { RepairContextBundle, RepairContextDraft } from './contextTypes';
import { discardContextDraft } from './contextValidation';

const bundle: RepairContextBundle = { assetVersionId: 'v1', revision: 2,
  selectionContext: { assetVersionId: 'v1', revision: 2, selections: [], protectionNote: 'SERVER_PROTECTION', preserveObservedGeometry: true, source: 'USER_PROVIDED' },
  references: [], readOnly: false };
const draft: RepairContextDraft = { assetVersionId: 'v1', baseRevision: 2,
  selections: [{ boundaryLoopId: 'B001', role: 'REPAIR', name: 'UNSAVED_REGION', note: '人工说明' }],
  protectionNote: 'UNSAVED_PROTECTION' };
function binding(local: RepairContextDraft | null): RepairContextBinding {
  return { bundle, draft: local, loading: false, busy: false, readOnly: false, error: '', boundaries: [],
    focused: 'OBSERVED', onFocus: () => undefined, onDraftChange: () => undefined, onReload: () => undefined,
    onSave: async () => undefined, onAdd: async () => undefined, onEdit: async () => undefined, onDelete: async () => undefined };
}
test('recreating the Agent panel retains the controller-owned unsaved protection draft', () => {
  const beforeClosing = renderToStaticMarkup(<RepairContextPanel binding={binding(draft)} />);
  const afterReopening = renderToStaticMarkup(<RepairContextPanel binding={binding(draft)} />);
  assert.match(beforeClosing, /UNSAVED_PROTECTION/);
  assert.match(afterReopening, /UNSAVED_PROTECTION/);
  assert.doesNotMatch(afterReopening, />SERVER_PROTECTION</);
  assert.match(afterReopening, /关闭面板或切换阶段不会丢失/);
});
test('explicit reload displays server protection despite unchanged version and revision', () => {
  const drafts = discardContextDraft({ v1: draft }, 'v1');
  const reloaded = renderToStaticMarkup(<RepairContextPanel binding={binding(drafts.v1 ?? null)} />);
  assert.match(reloaded, /SERVER_PROTECTION/);
  assert.doesNotMatch(reloaded, /UNSAVED_PROTECTION/);
});
