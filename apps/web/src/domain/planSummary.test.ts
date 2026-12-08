import test from 'node:test';
import assert from 'node:assert/strict';
import { planSummary } from './planSummary';
import type { PlanDraft } from '../features/production/types';

const draft: PlanDraft = { assetVersionId: 'v', strategy: 'planar_patch_v1', assumptions: ['边界拟合符合平面先验'],
  requiresHumanConfirmation: true, usesGPU: false, candidateCount: 1,
  rationale: '{"draft":{"rationale":"边界实测平面残差低于阈值，保留原输入面。"}}', parameters: { boundaryLoopId: 'B002' } };
test('structured draft summary uses persisted fields and keeps complete original text', () => {
  const result = planSummary(draft, 'B001');
  assert.equal(result.boundary, 'B002');
  assert.equal(result.basis, '边界实测平面残差低于阈值，保留原输入面。');
  assert.equal(result.original, draft.rationale);
  assert.deepEqual(result.assumptions, draft.assumptions);
  assert.match(result.next, /人工确认/);
});
test('stale and manual review drafts never advise direct execution', () => {
  assert.match(planSummary(draft, '', true).next, /重新生成/);
  assert.match(planSummary({ ...draft, strategy: 'manual_review' }).next, /不能直接执行/);
  assert.match(planSummary({ ...draft, rationale: '' }).basis, /未提供/);
  assert.equal(planSummary({ ...draft, rationale: 'ordinary explanation' }).basis, 'ordinary explanation');
});
