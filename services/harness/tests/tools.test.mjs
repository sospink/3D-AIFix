import assert from 'node:assert/strict';
import test from 'node:test';
import { apply } from '../src/aifix_harness/profile/planner-tools.mjs';

test('only bounded read-only tools are registered and a different asset version is rejected', async () => {
  const tools = new Map();
  let guard;
  let requestGuard;
  apply({ on(_name, handler) {requestGuard = handler;}, tools: {
    register(tool) { tools.set(tool.name, tool); },
    guard(fn) { guard = fn; },
  } }, { context: { assetVersionId: 'v2', analysisSummary: 'unverified' }, methods: [] });
  assert.deepEqual([...tools.keys()], ['get_asset_analysis', 'get_repair_methods']);
  await assert.rejects(tools.get('get_asset_analysis').execute({asset_version_id: 'v1'}));
  assert.equal((await tools.get('get_asset_analysis').execute({asset_version_id: 'v2'})).evidenceSource,
    'USER_PROVIDED_SUMMARY');
  assert.match(guard({name:'bash'}), /not permitted/);
  for (let i=0; i<8; i++) assert.equal(guard({name:'get_repair_methods'}), undefined);
  assert.match(guard({name:'get_repair_methods'}), /limit/);
  for (let i=0; i<4; i++) assert.equal(requestGuard({}, () => 'stream'), 'stream');
  assert.throws(() => requestGuard({}, () => 'stream'), /limit/);
});
