import test from 'node:test';
import assert from 'node:assert/strict';
import { contextDraftStorageKey, persistContextDrafts, readContextDrafts } from './contextDraftStore';
import type { RepairContextDraft } from './contextTypes';
const draft: RepairContextDraft = { assetVersionId: 'v1', baseRevision: 8, protectionNote: '保留壁厚',
  selections: [{ boundaryLoopId: 'B001', role: 'OPENING', note: '人工确认杯口' }] };
function store() { const records = new Map<string, string>(); return { records, getItem: (key: string) => records.get(key) ?? null, setItem: (key: string, value: string) => { records.set(key, value); } }; }
test('browser back/remount can restore version drafts with their original optimistic revision', () => {
  const storage = store(), key = contextDraftStorageKey('operator', 'asset-a');
  persistContextDrafts(storage, key, { v1: draft });
  assert.deepEqual(readContextDrafts(storage, key).v1, draft);
  assert.equal(readContextDrafts(storage, contextDraftStorageKey('other-user', 'asset-a')).v1, undefined);
  assert.equal(readContextDrafts(storage, contextDraftStorageKey('operator', 'asset-b')).v1, undefined);
  persistContextDrafts(storage, key, {});
  assert.deepEqual(readContextDrafts(storage, key), {});
});
test('corrupt or foreign-shaped browser data is ignored instead of becoming a submitted context', () => {
  const storage = store(); storage.setItem('draft', '{bad json');
  assert.deepEqual(readContextDrafts(storage, 'draft'), {});
  storage.setItem('draft', JSON.stringify({ v1: { ...draft, assetVersionId: 'v2' }, v3: { ...draft, assetVersionId: 'v3', baseRevision: -1 } }));
  assert.deepEqual(readContextDrafts(storage, 'draft'), {});
});
