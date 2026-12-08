import test from 'node:test';
import assert from 'node:assert/strict';
import { signInLandingRoute, liveRouteUrl, readLiveRoute } from '../features/production/route';
import { requiresConfirmedSymmetryPlane } from './symmetryStrategies';

test('successful explicit login lands at overview without a previous account asset or admin panel', () => {
  for (const page of ['studio', 'archives', 'users', 'assets', 'workspace']) {
    const previous = readLiveRoute(`?page=${page}&project=private&asset=previous&panel=monitoring`);
    assert.equal(liveRouteUrl(signInLandingRoute()), '/?page=workspace');
    assert.equal(previous.projectId, 'private');
  }
  const deepLink = '/?page=studio&project=p&asset=a&view=compare';
  assert.equal(liveRouteUrl(readLiveRoute(deepLink.slice(1))), deepLink);
});

test('both whole-object and local-counterpart methods require a confirmed plane', () => {
  assert.equal(requiresConfirmedSymmetryPlane('mirror_patch_v1'), true);
  assert.equal(requiresConfirmedSymmetryPlane('local_symmetry_patch_v1'), true);
  assert.equal(requiresConfirmedSymmetryPlane('freeform_patch_v1'), false);
  assert.equal(requiresConfirmedSymmetryPlane(undefined), false);
});
