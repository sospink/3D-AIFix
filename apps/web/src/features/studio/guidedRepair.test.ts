import test from 'node:test';
import assert from 'node:assert/strict';
import { guidedParameters, recognize, selectionSummary, suggestedSelections, type RepairSuggestion } from './guidedRepair';
import type { RepairPlan } from '../production/types';

const suggestion: RepairSuggestion = { id:'s', assetVersionId:'v', contextRevision:1,
  strategy:'planar_patch_v1', goal:'保留表面', summary:'', protectionNote:'', items:[
    {boundaryLoopId:'B001',name:'第一处',decision:'REPAIR',role:'REPAIR',reason:'局部破损',source:'MEASUREMENT'},
    {boundaryLoopId:'B002',name:'第二处',decision:'UNCERTAIN',role:'OPENING',reason:'用途不明',source:'MEASUREMENT'},
  ] };

test('opening a workbench reads the record without starting recognition', async () => {
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (_input, init) => {
    calls.push(init?.method || 'GET'); return Response.json({data:null});
  };
  try {
    assert.equal(await recognize('asset','version',false,new AbortController().signal), null);
    assert.deepEqual(calls,['GET']);
  } finally { globalThis.fetch = original; }
});
test('operator decisions survive refresh and override initial suggestions in the plan scope', () => {
  const edits = suggestedSelections(suggestion, {B001:'OPENING'});
  assert.equal(selectionSummary(edits),'发现 2 处开口，本次修补 0 处，保留 2 处。');
  assert.deepEqual(suggestedSelections({...suggestion,appliedSelections:edits},{}),edits);
});
test('manual and symmetry drafts need individual review; single-click honors the exact drafted parameters', () => {
  function draft(strategy:string): RepairPlan {
    return {id:'p',assetId:'a',assetVersionId:'v',status:'DRAFT',draft:{assetVersionId:'v',strategy,assumptions:[],
      requiresHumanConfirmation:true,usesGPU:false,candidateCount:1,rationale:'',parameters:{boundaryLoopIds:['B001','B003']}}};
  }
  assert.equal(guidedParameters(draft('manual_review')),null);
  assert.equal(guidedParameters(draft('mirror_patch_v1')),null);
  assert.deepEqual(guidedParameters(draft('multi_boundary_patch_v1')),{boundaryLoopIds:['B001','B003']});
});
