import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeConsolePath, type ConsoleAccess } from './consoleEntry';
import { readLiveRoute, liveRouteUrl } from '../production/route';

const task = '11111111-2222-3333-4444-555555555555';
const access: ConsoleAccess = { username: 'reader', projectId: 'p1', projectRole: 'VIEWER', admin: false, canWrite: false,
  assetId: 'a1', assetVersionId: 'v1', assetName: '托盘', taskIds: [task] };

test('project mounts reject mismatched assets, projects, native admin and task requests', () => {
  assert.equal(nativeConsolePath(access, 'p1', 'shared'), '/harness-native/p1/shared/');
  assert.equal(nativeConsolePath(access, 'p1', 'consult', 'a1'), '/harness-native/p1/consult/a1/');
  assert.throws(() => nativeConsolePath(access, 'p2', 'shared'));
  assert.throws(() => nativeConsolePath(access, 'p1', 'consult', 'a2'));
  assert.throws(() => nativeConsolePath(access, 'p1', 'admin'));
  assert.throws(() => nativeConsolePath({...access, projectId: '..'}, '..', 'shared'));
  assert.throws(() => nativeConsolePath({...access, taskIds: []}, 'p1', 'shared', '', task));
  assert.equal(nativeConsolePath({...access,admin:true}, 'p1', 'admin'), '/harness-native/p1/admin/');
});
test('existing planning deep links focus only a validated project repair task', () => {
  assert.equal(nativeConsolePath(access, 'p1', 'shared', '', task), '/harness-native/p1/shared/#task='+task);
  const url='/?page=harness&project=p1&task='+task;
  assert.equal(liveRouteUrl(readLiveRoute(url.slice(1))), url);
});
test('consultations round-trip asset identity without carrying it into shared repair or admin', () => {
  const url='/?page=harness&project=p1&mode=consult&asset=a1';
  assert.equal(liveRouteUrl(readLiveRoute(url.slice(1))), url);
  assert.equal(readLiveRoute('?page=harness&mode=admin&asset=a1').assetId, '');
  assert.equal(liveRouteUrl({page:'harness',assetId:'a1',projectId:'p1'}),'/?page=harness&project=p1');
});
