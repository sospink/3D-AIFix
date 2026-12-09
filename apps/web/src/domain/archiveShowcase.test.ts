import assert from 'node:assert/strict';
import test from 'node:test';
import { archivedAppearanceLabel, archivedExhibitFile, archivedExhibitName } from './archiveShowcase';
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
test('exhibit prefers embedded appearance frozen in the same adopted candidate', () => {
  const preview = { ...file, id: 'visual', role: 'preview', format: 'glb', name: 'candidate.glb', contentUrl: '/api/v1/files/visual/content' };
  assert.equal(archivedExhibitFile(archive({ id: 'v1', files: [file, preview] }))?.id, 'visual');
  assert.equal(archivedExhibitFile(archive({ id: 'v1', files: [file, { ...preview, versionId: 'v2' }] }))?.id, 'f1');
  assert.equal(archivedExhibitFile(archive({ id: 'v1', files: [file, { ...preview, assetId: 'a2' }] }))?.id, 'f1');
  assert.equal(archivedExhibitFile(archive({ id: 'v1', files: [file, { ...preview, contentUrl: 'https://other.example/preview.glb' }] }))?.id, 'f1');
  assert.equal(archivedExhibitFile(archive({ id: 'v1', files: [{ ...preview, role: 'patch' }] })), null);
});
test('display name comes from frozen asset, not a later rename', () => {
  const record = archive(null);
  record.assetName = 'later name';
  record.manifest!.asset = { name: 'adopted name' };
  assert.equal(archivedExhibitName(record), 'adopted name');
});
test('an archived high-detail GLB opens its display preview regardless of manifest order', () => {
  const full = { ...file, format: 'glb', name: 'candidate.glb', byteSize: 120098236 };
  const preview = { ...file, id: 'display', role: 'preview', format: 'glb', name: 'display-preview.glb',
    contentUrl: '/api/v1/files/display/content', byteSize: 4800816 };
  for (const files of [[full, preview], [preview, full]]) {
    assert.equal(archivedExhibitFile(archive({ id: 'v1', files }))?.id, 'display');
  }
  assert.equal(archivedExhibitFile(archive({ id: 'v1', files: [full] }))?.id, full.id);
});
test('archive appearance only claims preserved texture from frozen evidence', () => {
  assert.equal(archivedAppearanceLabel(archive({ id: 'v1', quality: null })), '归档原材质');
  assert.equal(archivedAppearanceLabel(archive({ id: 'v1', quality: {
    appearance: { texturesPreserved: true, patchAppearance: 'INFERRED_NOT_CAPTURED' },
  } })), '归档贴图 · 补片外观为推断');
});
test('archive showcase deep link survives refresh without leaking into other pages', () => {
  const route = { page: 'archives' as const, projectId: 'p1', assetId: '', archiveId: 'r1' };
  assert.deepEqual(readLiveRoute(liveRouteUrl(route).slice(1)), route);
  assert.equal(readLiveRoute('?page=assets&archive=r1').archiveId, undefined);
  assert.equal(liveRouteUrl({ ...route, page: 'assets' }).includes('archive='), false);
});
test('Studio showcase preserves its model and project on refresh for editing and preview', () => {
  const route = { page: 'studio' as const, projectId: 'p1', assetId: 'a1', archiveId: 'r1' };
  for (const variant of [route, { ...route, exhibitEdit: true }]) {
    assert.deepEqual(readLiveRoute(liveRouteUrl(variant).slice(1)), variant);
  }
  for (const incomplete of ['?page=studio&archive=r1&view=make&asset=a1', '?page=studio&archive=r1&view=make&project=p1']) {
    assert.equal(readLiveRoute(incomplete).archiveId, undefined);
    assert.equal(readLiveRoute(incomplete).exhibitEdit, undefined);
  }
  assert.deepEqual(readLiveRoute('?page=studio&project=p1&asset=a1&view=compare'), {
    page: 'studio', projectId: 'p1', assetId: 'a1', studioView: 'compare',
  });
});
