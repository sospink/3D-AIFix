import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256Blob, sameUploadMetadata, uploadResumable, UPLOAD_CHUNK_BYTES, type UploadDraft, type UploadSession, type UploadTransport } from '../features/import/uploadSession';
import type { AssetRecord } from '../features/production/types';

const metadata = { projectId: 'project-a', name: '残缺模型', units: 'mm' as const, upAxis: 'Z' as const };
const asset = { id: 'created-once' } as AssetRecord;
test('source declaration is part of resumable upload identity, with legacy local default', () => {
  const value = { ...metadata, filename: 'model.obj', sizeBytes: 20, sha256: 'hash' };
  assert.equal(sameUploadMetadata(value, { ...value, sourceType: 'LOCAL_IMPORT' }), true);
  assert.equal(sameUploadMetadata(value, { ...value, sourceType: 'SCAN' }), false);
});
function fixture(file: File) {
  let session: UploadSession;
  const counts = { create: 0, get: 0, chunks: [] as number[], complete: 0, createKeys: [] as string[] };
  const transport: UploadTransport = {
    create: async input => {
      counts.create++; counts.createKeys.push(input.idempotencyKey);
      session ??= { ...input, id: 'session-test-123', status: 'OPEN', chunkSizeBytes: UPLOAD_CHUNK_BYTES,
        chunkCount: Math.ceil(file.size / UPLOAD_CHUNK_BYTES), uploadedChunks: [], uploadedBytes: 0,
        assetId: null, taskId: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86400000).toISOString() };
      return structuredClone(session);
    },
    get: async () => { counts.get++; return structuredClone(session); },
    chunk: async (_id, index, part, sha256) => {
      counts.chunks.push(index);
      assert.equal(sha256, await sha256Blob(part, new AbortController().signal));
      session.uploadedChunks.push({ index, sizeBytes: part.size, sha256 }); session.uploadedBytes += part.size;
      return structuredClone(session);
    },
    complete: async () => { counts.complete++; session.status = 'COMPLETED'; session.assetId = asset.id; return asset; },
  };
  return { transport, counts, session: () => session };
}
test('interrupted chunk upload resumes only missing chunks and preserves the original creation key', async () => {
  const file = new File([new Uint8Array(UPLOAD_CHUNK_BYTES + 17)], 'damaged.obj');
  const fake = fixture(file), abort = new AbortController();
  let draft: UploadDraft | undefined;
  const chunk = fake.transport.chunk;
  fake.transport.chunk = async (...args) => { const result = await chunk(...args); abort.abort(); return result; };
  await assert.rejects(uploadResumable({ file, metadata, signal: abort.signal, transport: fake.transport,
    onDraft: value => { draft = value; }, onProgress: () => {} }), { name: 'AbortError' });
  assert.deepEqual(fake.counts.chunks, [0]);
  fake.transport.chunk = chunk;
  const result = await uploadResumable({ file, metadata, draft, signal: new AbortController().signal, transport: fake.transport,
    onDraft: value => { draft = value; }, onProgress: () => {} });
  assert.equal(result.id, asset.id);
  assert.equal(fake.counts.create, 1);
  assert.equal(fake.counts.get, 1);
  assert.deepEqual(fake.counts.chunks, [0, 1]);
  assert.equal(fake.counts.complete, 1);
});
test('lost creation response retries with the same persisted idempotency key', async () => {
  const file = new File(['v 0 0 0'], 'damaged.obj'), fake = fixture(file);
  let draft: UploadDraft | undefined, first = true;
  const create = fake.transport.create;
  fake.transport.create = async (...args) => { const result = await create(...args); if (first) { first = false; throw new Error('lost response'); } return result; };
  const options = { file, metadata, transport: fake.transport, signal: new AbortController().signal,
    onDraft: (value: UploadDraft) => { draft = value; }, onProgress: () => {} };
  await assert.rejects(uploadResumable(options), /lost response/);
  assert.ok(draft?.idempotencyKey);
  assert.equal(draft?.sessionId, undefined);
  await uploadResumable({ ...options, draft });
  assert.equal(fake.counts.createKeys[0], fake.counts.createKeys[1]);
  assert.equal(fake.counts.chunks.length, 1);
});
test('lost completion response reads completed session and returns the same asset without sending any file again', async () => {
  const file = new File(['v 0 0 0'], 'damaged.obj'), fake = fixture(file);
  let draft: UploadDraft | undefined, first = true;
  const complete = fake.transport.complete;
  fake.transport.complete = async (...args) => { const result = await complete(...args); if (first) { first = false; throw new Error('completion unknown'); } return result; };
  const options = { file, metadata, transport: fake.transport, signal: new AbortController().signal,
    onDraft: (value: UploadDraft) => { draft = value; }, onProgress: () => {} };
  await assert.rejects(uploadResumable(options), /completion unknown/);
  const result = await uploadResumable({ ...options, draft });
  assert.equal(result.id, asset.id);
  assert.equal(fake.counts.create, 1);
  assert.equal(fake.counts.get, 1);
  assert.equal(fake.counts.chunks.length, 1);
});
test('restoring a different file with matching filename and length is rejected before network writes', async () => {
  const file = new File(['original'], 'damaged.obj'), fake = fixture(file);
  let draft: UploadDraft | undefined;
  await uploadResumable({ file, metadata, transport: fake.transport, signal: new AbortController().signal,
    onDraft: value => { draft = value; }, onProgress: () => {} });
  await assert.rejects(uploadResumable({ file: new File(['modified'], 'damaged.obj'), metadata, draft,
    transport: fake.transport, signal: new AbortController().signal, onDraft: () => {}, onProgress: () => {} }), /内容或导入设置/);
  assert.equal(fake.counts.get, 0);
  assert.equal(fake.counts.create, 1);
});
test('expired session cannot be revived and inconsistent received-byte lists are rejected', async () => {
  const file = new File(['original'], 'damaged.obj'), fake = fixture(file);
  let draft: UploadDraft | undefined;
  await uploadResumable({ file, metadata, transport: fake.transport, signal: new AbortController().signal,
    onDraft: value => { draft = value; }, onProgress: () => {} });
  const options = { file, metadata, draft, transport: fake.transport, signal: new AbortController().signal, onDraft: () => {}, onProgress: () => {} };
  fake.session().status = 'EXPIRED';
  await assert.rejects(uploadResumable(options), /过期/);
  assert.equal(fake.counts.create, 1);
  fake.session().status = 'OPEN'; fake.session().uploadedBytes++;
  await assert.rejects(uploadResumable(options), /进度与分块清单不一致/);
});
