import test from 'node:test';
import assert from 'node:assert/strict';
import { readUploadDrafts, removeUploadDraft, saveUploadDraft } from '../features/import/uploadDraftStore';
import type { UploadDraft } from '../features/import/uploadSession';
const fixture = (): UploadDraft => ({ projectId: 'p1', name: '测试模型', filename: 'test.obj', sizeBytes: 10,
  sha256: 'a'.repeat(64), units: 'mm', upAxis: 'Z', idempotencyKey: crypto.randomUUID(), createdAt: new Date().toISOString() });
function memory() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); },
    removeItem: (key: string) => { items.delete(key); }, items };
}
test('resume records are isolated by user/project and saved without extraneous sensitive fields', () => {
  const storage = memory(), draft = fixture();
  assert.equal(saveUploadDraft(storage, 'alice', 'p1', { ...draft, token: 'must-not-persist' } as UploadDraft), true);
  assert.equal(readUploadDrafts(storage, 'alice', 'p1').length, 1);
  assert.equal(readUploadDrafts(storage, 'bob', 'p1').length, 0);
  assert.equal(readUploadDrafts(storage, 'alice', 'p2').length, 0);
  assert.doesNotMatch([...storage.items.values()].join(), /token|must-not-persist/);
  saveUploadDraft(storage, 'alice', 'p1', { ...draft, sessionId: 'session-test-123' });
  assert.equal(readUploadDrafts(storage, 'alice', 'p1').length, 1);
  assert.equal(readUploadDrafts(storage, 'alice', 'p1')[0].sessionId, 'session-test-123');
  removeUploadDraft(storage, 'alice', 'p1', draft.idempotencyKey);
  assert.deepEqual(readUploadDrafts(storage, 'alice', 'p1'), []);
});
test('broken or foreign records are ignored and disabled browser storage does not crash upload setup', () => {
  const storage = memory(), draft = fixture();
  saveUploadDraft(storage, 'alice', 'p1', draft);
  const key = [...storage.items.keys()][0];
  storage.setItem(key, JSON.stringify([{ ...draft, projectId: 'foreign' }, { ...draft, sha256: 'invalid' }, draft]));
  assert.deepEqual(readUploadDrafts(storage, 'alice', 'p1'), [draft]);
  storage.setItem(key, '{');
  assert.deepEqual(readUploadDrafts(storage, 'alice', 'p1'), []);
  const denied = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
  assert.deepEqual(readUploadDrafts(denied, 'alice', 'p1'), []);
  assert.equal(saveUploadDraft(denied, 'alice', 'p1', draft), false);
});
test('scan origin survives a refresh and stays isolated from another account', () => {
  const storage = memory(), draft = { ...fixture(), sourceType: 'SCAN' as const };
  saveUploadDraft(storage, 'alice', 'p1', draft);
  assert.equal(readUploadDrafts(storage, 'alice', 'p1')[0].sourceType, 'SCAN');
  assert.deepEqual(readUploadDrafts(storage, 'bob', 'p1'), []);
});
