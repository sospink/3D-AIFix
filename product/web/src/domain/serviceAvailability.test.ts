import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiClientError, apiRequest, isServiceUnavailable } from '../shared/api/client';

test('service outages are distinct from access denial, missing resources and cancellation', () => {
  for (const status of [0, 500, 502, 503, 504]) {
    assert.ok(isServiceUnavailable(new ApiClientError(status, 'UNAVAILABLE', 'unavailable')));
  }
  for (const status of [400, 401, 403, 404, 409, 429]) {
    assert.equal(isServiceUnavailable(new ApiClientError(status, 'REJECTED', 'rejected')), false);
  }
  assert.equal(isServiceUnavailable(new DOMException('cancelled', 'AbortError')), false);
  assert.equal(isServiceUnavailable(new TypeError('Cannot read properties of undefined')), false);
});

test('network failure is normalized without exposing browser error text', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  try {
    await assert.rejects(apiRequest('/projects'), (error: unknown) =>
      error instanceof ApiClientError && error.status === 0 && isServiceUnavailable(error));
  } finally { globalThis.fetch = original; }
});

test('cancelled reads preserve cancellation and are not reported as an outage', async () => {
  const original = globalThis.fetch;
  const cancellation = new DOMException('cancelled', 'AbortError');
  globalThis.fetch = async () => { throw cancellation; };
  try {
    await assert.rejects(apiRequest('/projects'), error => error === cancellation);
  } finally { globalThis.fetch = original; }
});

test('a gateway response retains its status for the shared recovery view', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('upstream unavailable', { status: 503 });
  try {
    await assert.rejects(apiRequest('/projects'), (error: unknown) =>
      error instanceof ApiClientError && error.status === 503 && isServiceUnavailable(error));
  } finally { globalThis.fetch = original; }
});
