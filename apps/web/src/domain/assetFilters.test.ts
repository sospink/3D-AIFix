import test from 'node:test';
import assert from 'node:assert/strict';
import { assetFilterQuery } from './assetFilters';
import { previewFile } from '../features/assets/assetLineage';
import { modelDownloadCategory } from './downloadPolicy';
import type { AssetRecord } from '../features/production/types';

test('asset filters map source and business stages to full-project server query', () => {
  assert.deepEqual(assetFilterQuery({ sourceFilter: '真实扫描', statusFilter: '待评审' }), { source: 'SCAN', stage: 'review_pending' });
  assert.deepEqual(assetFilterQuery({ sourceFilter: '本地导入', statusFilter: '处理中' }), { source: 'LOCAL_IMPORT', stage: 'running' });
  assert.deepEqual(assetFilterQuery({ sourceFilter: '全部来源', statusFilter: '全部状态' }), { source: 'ALL', stage: 'ALL' });
});
test('summary-only assets expose their authorized current preview without fetching a second detail', () => {
  const file = { id: 'preview', role: 'preview', format: 'glb', name: 'working.glb', byteSize: 100, sha256: 'hash', contentUrl: '/api/v1/files/preview/content' };
  const record: AssetRecord = { id: 'a', projectId: 'p', name: 'A', status: 'READY', currentVersionId: 'v', units: 'm', upAxis: 'Y',
    summary: { stage: 'boundary_pending', dimensionsMm: [10, 20, 30], analysisVersionId: 'v',
      previewVersionId: 'v', previewVersionKind: 'CANONICAL', previewFile: file, latestPlan: null } };
  assert.equal(record.versions, undefined);
  assert.equal(previewFile(record), file);
  assert.equal(modelDownloadCategory({ kind: record.summary!.previewVersionKind! }, file), 'WORKING');
  record.summary!.previewVersionKind = 'CANDIDATE';
  assert.equal(modelDownloadCategory({ kind: record.summary!.previewVersionKind! }, file), 'CANDIDATE');
  assert.equal(previewFile({ ...record, summary: { ...record.summary!, previewFile: null } }), null);
});
