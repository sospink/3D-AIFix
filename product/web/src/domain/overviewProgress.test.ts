import test from 'node:test';
import assert from 'node:assert/strict';
import { overviewAgentSteps } from './overviewProgress';
import type { AssetRecord, MeshAnalysis } from '../features/production/types';
import type { OverviewAsset } from '../features/workspace/overviewTypes';

const summary: OverviewAsset = {
  id: 'asset', name: '模型', status: 'ARCHIVED', stage: 'ARCHIVED',
  currentVersionId: 'input', inputVersionId: 'input', candidateVersionId: 'candidate',
  adoptedVersionId: 'candidate', updatedAt: '2026-12-07T04:00:00Z', planId: 'plan', planStatus: 'READY',
};
const analysis: MeshAnalysis = {
  kind: 'MESH_ANALYSIS', schemaVersion: 1, assetVersionId: 'input', units: 'mm', upAxis: 'Y',
  bounds: { min: [0, 0, 0], max: [1, 1, 1], center: [.5, .5, .5], dimensions: [1, 1, 1] },
  vertexCount: 8, faceCount: 10, boundaryEdgeCount: 4, nonManifoldEdgeCount: 0, degenerateFaceCount: 0,
  connectedComponents: 1, watertight: false, consistentWinding: true, boundaryLoops: [],
  repairable: true, warnings: [], supportedStrategies: [],
};
const record = (): AssetRecord => ({
  id: 'asset', projectId: 'project', name: '模型', status: 'ARCHIVED', units: 'mm', upAxis: 'Y',
  currentVersionId: 'input',
  versions: [
    { id: 'source', kind: 'SOURCE', status: 'READY', files: [] },
    { id: 'input', kind: 'CANONICAL', sourceVersionId: 'source', status: 'READY', files: [], analysis },
    { id: 'candidate', kind: 'CANDIDATE', sourceVersionId: 'input', taskId: 'repair-job', status: 'ADOPTED', files: [] },
  ],
  tasks: [
    { id: 'analysis', taskType: 'ANALYZE_MODEL', inputVersionId: 'source', status: 'COMPLETED', createdAt: '2026-12-07T01:00:00Z', updatedAt: '2026-12-07T01:11:00Z' },
    { id: 'plan-job', taskType: 'AGENT_PLAN', inputVersionId: 'input', status: 'COMPLETED', createdAt: '2026-12-07T02:00:00Z', updatedAt: '2026-12-07T02:11:00Z' },
    { id: 'repair-job', taskType: 'REPAIR_MODEL', inputVersionId: 'input', planId: 'plan', status: 'COMPLETED' },
  ],
  plans: [{
    id: 'plan', assetId: 'asset', assetVersionId: 'input', status: 'READY', taskId: 'plan-job',
    createdAt: '2026-12-07T02:00:00Z',
    draft: { assetVersionId: 'input', strategy: 'fill', assumptions: [], requiresHumanConfirmation: true, usesGPU: false, candidateCount: 1, rationale: '' },
  }],
  decisions: [{ candidateVersionId: 'candidate', decision: 'ADOPT', note: '', createdAt: '2026-12-07T03:11:00Z' }],
});
test('overview step timestamps use completed jobs and the matching candidate decision', () => {
  const steps = overviewAgentSteps(summary, record());
  assert.deepEqual(steps.map(step => step.state), ['COMPLETE', 'COMPLETE', 'COMPLETE']);
  assert.deepEqual(steps.map(step => step.completedAt), [
    '2026-12-07T01:11:00Z', '2026-12-07T02:11:00Z', '2026-12-07T03:11:00Z',
  ]);
});
test('a new upload and foreign asset cannot inherit previous completion times', () => {
  const next = record();
  next.currentVersionId = 'new-source';
  next.versions?.push({ id: 'new-source', kind: 'SOURCE', status: 'READY', files: [] });
  const steps = overviewAgentSteps({ ...summary, stage: 'ANALYSIS' }, next);
  assert.ok(steps.every(step => step.completedAt === undefined));
  assert.deepEqual(steps.map(step => step.state), ['ACTIVE', 'PENDING', 'PENDING']);
  assert.ok(overviewAgentSteps(summary, { ...record(), id: 'other' }).every(step => step.completedAt === undefined));
});
test('missing completion times stay unknown and pending confirmation uses an active state', () => {
  const next = record();
  next.tasks = next.tasks?.map(task => ({ ...task, updatedAt: undefined }));
  next.decisions = [];
  const steps = overviewAgentSteps({ ...summary, stage: 'CONFIRMATION' }, next);
  assert.ok(steps.every(step => step.completedAt === undefined));
  assert.equal(steps[2].name, '等待确认');
  assert.equal(steps[2].state, 'ACTIVE');
});
test('a newer plan for the same input does not rewrite the adopted candidate timeline', () => {
  const next = record();
  next.plans?.push({ ...next.plans[0], id: 'later-plan', taskId: 'later-task', createdAt: '2026-12-07T04:00:00Z' });
  next.tasks?.push({ id: 'later-task', status: 'COMPLETED', updatedAt: '2026-12-07T04:10:00Z' });
  assert.equal(overviewAgentSteps(summary, next)[1].completedAt, '2026-12-07T02:11:00Z');
});
