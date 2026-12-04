import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_ASSETS, INITIAL_RUN } from './fixtures';
import { decodeDemoSession, encodeDemoSession } from './session';
import { planFingerprint } from '../domain/workflow';

test('refresh snapshots preserve changed demo goals without pretending to persist local files', () => {
  const demo = { ...INITIAL_ASSETS[0], planSnapshot: planFingerprint(INITIAL_ASSETS[0]),
    repairGoal: 'Changed goal awaiting a new plan' };
  const json = encodeDemoSession({
    assets: [demo, { ...demo, id: 'LOCAL-123', localModelId: 'local-123' }],
    activeRun: INITIAL_RUN, archives: [], studioSessions: {},
  });
  const decoded = decodeDemoSession(json)!;
  assert.equal(decoded.assets.length, 1);
  assert.equal(decoded.assets[0].repairGoal, demo.repairGoal);
  assert.notEqual(decoded.assets[0].planSnapshot, planFingerprint(decoded.assets[0]));
});
test('broken or unrelated stored data is ignored', () => {
  assert.equal(decodeDemoSession(null), null);
  assert.equal(decodeDemoSession('not json'), null);
  assert.equal(decodeDemoSession('{"version":2}'), null);
});
