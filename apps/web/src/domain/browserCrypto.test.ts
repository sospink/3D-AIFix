import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { randomUuid } from '../shared/runtime/browserCrypto';
import { sha256Blob } from '../features/import/uploadSession';

test('HTTP UUID uses secure bytes with RFC version and variant without randomUUID', () => {
  const id = randomUuid({ getRandomValues: bytes => { bytes.fill(0xff); return bytes; } });
  assert.equal(id, 'ffffffff-ffff-4fff-bfff-ffffffffffff');
});

test('native secure UUID is retained and missing secure randomness fails closed', () => {
  assert.equal(randomUuid({ randomUUID: () => 'native', getRandomValues: () => {
    throw new Error('must not run');
  } }), 'native');
  assert.throws(() => randomUuid(null), /安全随机数/);
});

test('browser upload SHA256 matches independent vectors and multi-block binary input', async () => {
  for (const bytes of [Buffer.alloc(0), Buffer.from('abc'), Buffer.alloc(2 * 1024 * 1024 + 17, 0xa5)]) {
    assert.equal(await sha256Blob(new Blob([new Uint8Array(bytes)]), new AbortController().signal),
      createHash('sha256').update(bytes).digest('hex'));
  }
});

test('cancelled upload hashing never returns a checksum', async () => {
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(sha256Blob(new Blob(['abc']), abort.signal), { name: 'AbortError' });
});
