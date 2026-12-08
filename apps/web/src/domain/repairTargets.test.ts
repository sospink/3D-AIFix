import test from 'node:test';
import assert from 'node:assert/strict';
import { radialBoundaryPair, radialPairIsSaved, savedRepairGoalMatches } from './repairTargets';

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
