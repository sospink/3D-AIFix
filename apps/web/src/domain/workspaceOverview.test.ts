import test from 'node:test';
import assert from 'node:assert/strict';
import { initialOverviewMode, overviewAction, overviewDate, overviewSelection } from './workspaceOverview';
import type { OverviewAsset } from '../features/workspace/overviewTypes';

const record = (id: string, stage: OverviewAsset['stage']): OverviewAsset => ({
  id, stage, name: id, status: 'READY', currentVersionId: id + '-input', adoptedVersionId: null,
  candidateVersionId: null, inputVersionId: null, updatedAt: '', planId: null, planStatus: null,
});
test('review layout is scoped to the current project reviewer; global admin always keeps operations', () => {
  assert.equal(initialOverviewMode('MEMBER', 'REVIEWER'), 'REVIEW');
  for (const role of ['OWNER', 'EDITOR', 'VIEWER'] as const) assert.equal(initialOverviewMode('MEMBER', role), 'OPERATIONS');
  assert.equal(initialOverviewMode('ADMIN', 'REVIEWER'), 'OPERATIONS');
});
test('expired selection follows actual new records and empty scopes have no synthetic asset', () => {
  assert.equal(overviewSelection('old', [record('new', 'REVIEW')]), 'new');
  assert.equal(overviewSelection('selected', [record('other', 'READY'), record('selected', 'REVIEW')]), 'selected');
  assert.equal(overviewSelection('old', []), '');
});
test('visitor actions stay read only while failures and review have explicit destinations', () => {
  assert.equal(overviewAction(record('r', 'REVIEW'), true), '查看模型');
  assert.equal(overviewAction(record('r', 'REVIEW')), '查看对比');
  assert.equal(overviewAction(record('f', 'FAILED')), '检查原因');
  assert.equal(overviewDate('invalid'), '时间未记录');
  assert.match(overviewDate('2026-12-05T16:30:00Z', true), /12\/06.*00:30/);
});
