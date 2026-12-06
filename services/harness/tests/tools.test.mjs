import assert from 'node:assert/strict';
import test from 'node:test';
import { apply } from '../src/aifix_harness/profile/planner-tools.mjs';
import { apply as visionGuard } from '../src/aifix_harness/profile/vision-guard.mjs';

test('only bounded read-only tools are registered and a different asset version is rejected', async () => {
  const tools = new Map();
  let guard;
  let requestGuard;
  apply({ on(_name, handler) {requestGuard = handler;}, tools: {
    register(tool) { tools.set(tool.name, tool); },
    guard(fn) { guard = fn; },
  } }, { context: { assetVersionId: 'v2', analysisSummary: 'unverified',
    evidenceSource:'USER_PROVIDED_SUMMARY' }, methods: [] });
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

test('native analysis tool returns saved user context and reference provenance separately', async () => {
  const tools = new Map();
  const selectionContext = {assetVersionId:'v2',revision:4,selections:[
    {boundaryLoopId:'B001',role:'REPAIR'},{boundaryLoopId:'B002',role:'OPENING'},
  ]};
  const references = [{id:'ref-1',assetVersionId:'v2',kind:'IMAGE',
    evidenceSource:'USER_PROVIDED_REFERENCE',visualAnalysisPerformed:false,
    file:{sha256:'a'.repeat(64)}}];
  apply({on(){}, tools:{register(tool){tools.set(tool.name,tool);},guard(){}}}, {
    context:{assetVersionId:'v2',evidenceSource:'MESH_ANALYSIS',selectionContext,references},
    methods:[],
  });
  const result = await tools.get('get_asset_analysis').execute({asset_version_id:'v2'});
  assert.deepEqual(result.selectionContext,selectionContext);
  assert.deepEqual(result.references,references);
  assert.equal(result.evidenceSource,'MESH_ANALYSIS');
  assert.equal(result.references[0].evidenceSource,'USER_PROVIDED_REFERENCE');
  assert.equal(result.references[0].visualAnalysisPerformed,false);
});

test('reference vision permits one model request and denies every tool execution', () => {
  let checkTool;
  let requestGuard;
  visionGuard({
    on(name, handler) { assert.equal(name, 'llm/stream'); requestGuard = handler; },
    tools: { guard(handler) { checkTool = handler; } },
  });
  for (const name of ['bash', 'read_image', 'get_asset_analysis', 'get_repair_methods']) {
    assert.match(checkTool({name}), /No tool execution/);
  }
  assert.equal(requestGuard({}, () => 'first actual request'), 'first actual request');
  assert.throws(() => requestGuard({}, () => 'must not retry'), /model-request limit/);
});
