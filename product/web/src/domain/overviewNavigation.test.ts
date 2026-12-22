import test from 'node:test';
import assert from 'node:assert/strict';
import { liveRouteUrl, readLiveRoute } from '../features/production/route';

test('review action keeps its selected asset and comparison intent across a refresh', () => {
  const route = { page: 'studio' as const, projectId: 'project-a', assetId: 'asset-a', studioView: 'compare' as const };
  const url = liveRouteUrl(route);
  assert.equal(url, '/?page=studio&project=project-a&asset=asset-a&view=compare');
  assert.deepEqual(readLiveRoute(url.slice(1)), route);
});
test('comparison intent cannot leak into another module or an empty studio route', () => {
  assert.equal(readLiveRoute('?page=assets&view=compare').studioView, undefined);
  assert.equal(readLiveRoute('?page=studio&view=compare').studioView, undefined);
  assert.equal(readLiveRoute('?page=studio&asset=a&view=unknown').studioView, undefined);
  assert.equal(liveRouteUrl({ page: 'archives', projectId: 'p', assetId: 'a', studioView: 'compare' }), '/?page=archives&project=p');
});
