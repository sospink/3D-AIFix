import test from 'node:test';
import assert from 'node:assert/strict';
import { referenceSource, versionTrackItems } from './versionTrack';
import type { AssetVersion } from '../production/types';

const scan: AssetVersion = { id: 'source', kind: 'SOURCE', status: 'READY', files: [] };
const joined: AssetVersion = {
  id: 'registered', kind: 'CANONICAL', status: 'READY', sourceVersionId: 'copy',
  presetStage: 'JOINED', presetSourceVersionId: scan.id, files: [],
};

test('comparison selects only the original referenced by that assembly, never a different upload', () => {
  const latest = { ...scan, id: 'latest' };
  assert.equal(referenceSource(joined, [latest, scan]), scan);
  assert.equal(referenceSource(joined, [latest]), undefined);
  assert.equal(referenceSource(joined, [{ ...scan, kind: 'CANONICAL' }]), undefined);
  assert.equal(referenceSource({ ...joined, presetSourceVersionId: undefined }, [scan]), undefined);
});

test('history reads left to right and excludes a completed staging alias, not failed attempts', () => {
  const items = versionTrackItems([
    { id: 'result', kind: 'CANDIDATE', status: 'ADOPTED', sourceVersionId: joined.id },
    joined,
    { id: 'copy', kind: 'CANONICAL', status: 'READY', presetStage: 'STAGING' },
    { id: 'failed', kind: 'CANONICAL', status: 'FAILED', presetStage: 'STAGING' },
    { id: 'initial', kind: 'CANONICAL', status: 'READY', sourceVersionId: scan.id },
    scan,
  ], { id: 'plan', assetId: 'a', assetVersionId: joined.id, status: 'APPROVED' }, () => ({}));
  assert.deepEqual(items.map(item => item.id), ['source', 'initial', 'failed', 'registered', 'plan', 'result']);
  assert.deepEqual(items.map(item => item.label), ['原始扫描', '缺损分析', '匹配参考', '前臂试拼', '修复方案', '修复结果']);
  assert.equal(items[2].sublabel, '失败');
  assert.equal(items.at(-1)?.sublabel, '已采用');
});
