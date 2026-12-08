import test from 'node:test';
import assert from 'node:assert/strict';
import { savedBatchTargets, radialBoundaryPair, radialPairIsSaved, savedRepairGoalMatches } from './repairTargets';

test('requires two distinct real IDs and saved repair roles for both', () => {
    const parameters = { boundaryLoopIds: ['B001', 'B002'] };
    assert.deepEqual(radialBoundaryPair(parameters), ['B001', 'B002']);
    assert.equal(radialPairIsSaved(parameters, [
      { boundaryLoopId: 'B001', role: 'REPAIR' }, { boundaryLoopId: 'B002', role: 'OPENING' },
    ]), false);
    assert.equal(radialPairIsSaved(parameters, [
      { boundaryLoopId: 'B001', role: 'REPAIR' }, { boundaryLoopId: 'B002', role: 'REPAIR' },
    ]), true);
  });
test('rejects duplicates, missing pairs and untyped IDs', () => {
    for (const value of [undefined, [], ['B001'], ['B001', 'B001'], ['B001', 2], ['B001', '../x']]) {
      assert.equal(radialBoundaryPair({ boundaryLoopIds: value }), null);
    }
  });
test('API-created goals remain version-bound without a UI suffix', () => {
  assert.equal(savedRepairGoalMatches('repair', 'repair', 'repair suffix', 'B001',
    { boundaryLoopId: 'B001' }), true);
  assert.equal(savedRepairGoalMatches('repair', 'repair', 'repair suffix', 'B002',
    { boundaryLoopId: 'B001' }), false);
  assert.equal(savedRepairGoalMatches('repair', 'edited', 'edited suffix', 'B001',
    { boundaryLoopId: 'B001' }), false);
  assert.equal(savedRepairGoalMatches('repair pair', 'repair pair', 'repair pair suffix', 'B002',
    { boundaryLoopIds: ['B001', 'B002'] }), true);
});
test('a group plan without a textual marker must match the full saved set', () => {
  const ids = ['B001', 'B002', 'B003'];
  const match = (saved: string[]) => savedRepairGoalMatches('repair', 'repair', 'repair with marker', '', { boundaryLoopIds: ids }, undefined, saved);
  assert.equal(match([...ids].reverse()), true);
  assert.equal(match(['B001', 'B002']), false);
});

test('one repair and one protected opening produce a single approved target', () => {
  const selections = [{boundaryLoopId:'B001',role:'REPAIR'},{boundaryLoopId:'B002',role:'OPENING'}];
  assert.deepEqual(savedBatchTargets(['B001','B002'], selections),['B001']);
  assert.equal(savedBatchTargets(['B001','B002'],selections.slice(0,1)),null);
  assert.deepEqual(savedBatchTargets(['B001'],selections.slice(0,1)),['B001']);
  assert.equal(savedBatchTargets(['B002'],selections.slice(1)),null);
});
