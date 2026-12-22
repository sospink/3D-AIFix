import test from 'node:test';
import assert from 'node:assert/strict';
import { apiBlobRequest, ApiClientError } from '../shared/api/client';
test('archive binary download uses the current authenticated same-origin session and accepts only nonempty ZIP content', async () => {
  const original = globalThis.fetch, controller = new AbortController();
  try {
    globalThis.fetch = async (input, init) => {
      assert.equal(input, '/api/v1/archives/test/export');
      assert.equal(init?.credentials, 'same-origin'); assert.equal(init?.signal, controller.signal);
      return new Response(new Uint8Array([0x50, 0x4b, 3, 4]), { headers: { 'Content-Type': 'application/zip' } });
    };
    assert.equal((await apiBlobRequest('/archives/test/export', controller.signal)).size, 4);
    globalThis.fetch = async () => new Response('<html>login</html>', { headers: { 'Content-Type': 'text/html' } });
    await assert.rejects(apiBlobRequest('/archives/test/export'), /未返回有效ZIP/);
    globalThis.fetch = async () => new Response(null, { headers: { 'Content-Type': 'application/zip' } });
    await assert.rejects(apiBlobRequest('/archives/test/export'), /归档包为空/);
  } finally { globalThis.fetch = original; }
});
test('archive errors remain actionable API errors rather than being downloaded as JSON files', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'INTEGRITY_FAILED', message: '归档文件校验失败' } }),
      { status: 409, headers: { 'Content-Type': 'application/json' } });
    await assert.rejects(apiBlobRequest('/archives/test/export'), (error: unknown) => error instanceof ApiClientError &&
      error.status === 409 && error.code === 'INTEGRITY_FAILED' && error.message === '归档文件校验失败');
  } finally { globalThis.fetch = original; }
});
