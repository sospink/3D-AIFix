import assert from 'node:assert/strict';
import test from 'node:test';
import { archivedExhibitFile, archivedExhibitName } from './archiveShowcase';
import { liveRouteUrl, readLiveRoute } from '../features/production/route';
import type { ArchiveRecord } from '../features/production/types';

const file = { id: 'f1', versionId: 'v1', assetId: 'a1', role: 'candidate', format: 'obj', name: 'adopted.obj', byteSize: 100, sha256: 'abc', contentUrl: '/api/v1/files/f1/content' };
function archive(candidate: unknown): ArchiveRecord {
  return { id: 'r1', projectId: 'p1', assetId: 'a1', candidateVersionId: 'v1', createdAt: '', manifest: { candidate } };
}
test('exhibit binds frozen adopted geometry, never patch or another candidate', () => {
  assert.equal(archivedExhibitFile(archive({ id: 'v1', files: [{ ...file, role: 'patch' }, file] }))?.id, 'f1');
  assert.equal(archivedExhibitFile(archive({ id: 'v2', files: [file] })), null);
  assert.equal(archivedExhibitFile(archive({ id: 'v1', files: [{ ...file, versionId: 'v2' }] })), null);
  assert.equal(archivedExhibitFile(archive({ id: 'v1', files: [{ ...file, assetId: 'a2' }] })), null);
});
test('malformed snapshots and external file links fail closed', () => {
  for (const candidate of [null, [], {}, { id: 'v1', files: null }, { id: 'v1', files: [null, { ...file, contentUrl: 'https://example.com/file' }] }]) {
    assert.equal(archivedExhibitFile(archive(candidate)), null);
  }
});
test('display name comes from frozen asset, not a later rename', () => {
  const record = archive(null);
  record.assetName = 'later name';
  record.manifest!.asset = { name: 'adopted name' };
  assert.equal(archivedExhibitName(record), 'adopted name');
});
test('archive showcase deep link survives refresh without leaking into other pages', () => {
  const route = { page: 'archives' as const, projectId: 'p1', assetId: '', archiveId: 'r1' };
  assert.deepEqual(readLiveRoute(liveRouteUrl(route).slice(1)), route);
  assert.equal(readLiveRoute('?page=assets&archive=r1').archiveId, undefined);
  assert.equal(liveRouteUrl({ ...route, page: 'assets' }).includes('archive='), false);
});
