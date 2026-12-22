import test from 'node:test';
import assert from 'node:assert/strict';
import { currentAnalysis, previewFile } from '../features/assets/assetLineage';
import type { AssetRecord, AssetVersion, MeshAnalysis, ModelFile } from '../features/production/types';

const preview = (id: string): ModelFile => ({
  id, role: 'preview', name: `${id}.glb`, format: 'glb', byteSize: 100, sha256: id,
  contentUrl: `/api/v1/files/${id}/content`,
});
const analysis = (id: string, width: number): MeshAnalysis => ({
  kind: 'MESH_ANALYSIS', schemaVersion: 1, assetVersionId: id, units: 'mm', upAxis: 'Y',
  bounds: { min: [0, 0, 0], max: [width, 20, 30], center: [width / 2, 10, 15], dimensions: [width, 20, 30] },
  vertexCount: 4, faceCount: 2, boundaryEdgeCount: 4, nonManifoldEdgeCount: 0, degenerateFaceCount: 0,
  connectedComponents: 1, watertight: false, consistentWinding: true, boundaryLoops: [],
  repairable: true, warnings: [], supportedStrategies: [],
});
const version = (id: string, kind: AssetVersion['kind'], parent?: string): AssetVersion => ({
  id, kind, sourceVersionId: parent, status: 'READY', files: [],
});
const asset = (currentVersionId: string, versions: AssetVersion[]): AssetRecord => ({
  id: 'asset-1', projectId: 'project-1', name: '实际模型', status: 'ANALYZING', units: 'mm',
  upAxis: 'Y', currentVersionId, versions,
});

test('new unanalysed source never borrows previous upload preview or dimensions', () => {
  const oldSource = version('source-old', 'SOURCE');
  const oldCanonical = { ...version('canonical-old', 'CANONICAL', oldSource.id),
    analysis: analysis('canonical-old', 90), files: [preview('old-preview')] };
  const newSource = version('source-new', 'SOURCE');
  const record = asset(newSource.id, [newSource, oldCanonical, oldSource]);
  assert.equal(previewFile(record), null);
  assert.equal(currentAnalysis(record), null);
});

test('source preview and analysis resolve only its own canonical child', () => {
  const own = { ...version('own-canonical', 'CANONICAL', 'source-new'),
    analysis: analysis('own-canonical', 12), files: [preview('own-preview')] };
  const foreign = { ...version('foreign-canonical', 'CANONICAL', 'source-old'),
    analysis: analysis('foreign-canonical', 99), files: [preview('foreign-preview')] };
  const record = asset('source-new', [foreign, own, version('source-new', 'SOURCE')]);
  assert.equal(previewFile(record)?.id, 'own-preview');
  assert.equal(currentAnalysis(record)?.assetVersionId, 'own-canonical');
});

test('candidate may inherit input analysis but cannot inherit input thumbnail as its geometry', () => {
  const input = { ...version('input', 'CANONICAL', 'source'), analysis: analysis('input', 15), files: [preview('input-preview')] };
  const candidate = version('candidate', 'CANDIDATE', input.id);
  const record = asset(candidate.id, [input, candidate, version('source', 'SOURCE')]);
  assert.equal(currentAnalysis(record)?.assetVersionId, input.id);
  assert.equal(previewFile(record), null);
  candidate.files.push(preview('candidate-preview'));
  assert.equal(previewFile(record)?.id, 'candidate-preview');
});

test('broken or cyclic version ancestry returns unknown without unrelated fallback', () => {
  const unrelated = { ...version('unrelated', 'CANONICAL'), analysis: analysis('unrelated', 100) };
  assert.equal(currentAnalysis(asset('missing', [unrelated])), null);
  assert.equal(previewFile(asset('missing', [unrelated])), null);
  const cycle = asset('candidate-a', [version('candidate-a', 'CANDIDATE', 'candidate-b'),
    version('candidate-b', 'CANDIDATE', 'candidate-a'), unrelated]);
  assert.equal(currentAnalysis(cycle), null);
});
