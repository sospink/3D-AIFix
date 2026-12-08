import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeConsolePath } from './consoleEntry';
import type { AgentConsoleEntry } from '../production/types';
import { readLiveRoute, liveRouteUrl } from '../production/route';

const origin = 'http://localhost:3000';
const entry = (entryUrl: string): AgentConsoleEntry => ({ entryUrl, readOnly: true, scope: 'GLOBAL_ADMIN_DIAGNOSTICS' });
test('native console accepts only the authorized project same-origin mount', () => {
  assert.equal(nativeConsolePath(entry('/harness-native/p1/'), 'p1', origin), '/harness-native/p1/');
  assert.equal(nativeConsolePath(entry(`${origin}/harness-native/p1/`), 'p1', origin), '/harness-native/p1/');
  for (const url of ['http://127.0.0.1:3080/', '/harness-native/p2/', '/api/v1/users', '/harness-native/p1/?token=secret', '/harness-native/p1/#secret', '//attacker.test/harness-native/p1/']) {
    assert.throws(() => nativeConsolePath(entry(url), 'p1', origin));
  }
  assert.throws(() => nativeConsolePath({ ...entry('/harness-native/p1/'), readOnly: false } as unknown as AgentConsoleEntry, 'p1', origin));
});
test('planning task focus is a validated navigation fragment without changing the authorized mount', () => {
  const task = '11111111-2222-3333-4444-555555555555';
  assert.equal(nativeConsolePath(entry('/harness-native/p1/'), 'p1', origin, task),
    '/harness-native/p1/#task=' + task);
  assert.throws(() => nativeConsolePath(entry('/harness-native/p1/'), 'p1', origin, '../other'));
  const route = readLiveRoute('?page=harness&project=p1&task=' + task);
  assert.equal(route.taskId, task);
  assert.ok(liveRouteUrl(route).includes('task=' + task));
  assert.equal(readLiveRoute('?page=assets&task=' + task).taskId, undefined);
});
test('harness route preserves its project context without carrying a model version or token', () => {
  const route = { page: 'harness' as const, projectId: 'p1', assetId: 'a1' };
  assert.equal(liveRouteUrl(route), '/?page=harness&project=p1');
  assert.deepEqual(readLiveRoute('?page=harness&project=p1'), { page: 'harness', projectId: 'p1', assetId: '' });
});
