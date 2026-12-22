import test from 'node:test';
import assert from 'node:assert/strict';
import type { AssetRecord, AssetVersion, ModelFile } from '../features/production/types';
import { overviewGeometry, overviewModelCoordinates } from './overviewGeometry';

const file = (id: string, role: string, format = 'obj'): ModelFile =>
  ({ id, role, name: `${id}.${format}`, format, byteSize: 10, sha256: 'a'.repeat(64), contentUrl: `/api/v1/files/${id}/content` });
const version = (id: string, kind: AssetVersion['kind'], parent?: string, status = 'READY'): AssetVersion => ({
  id, kind, sourceVersionId: parent, status, createdAt: id,
  files: [file(`${id}-model`, kind === 'SOURCE' ? 'source' : kind === 'CANONICAL' ? 'canonical' : 'candidate')],
});
const asset = (versions: AssetVersion[], currentVersionId = 'input'): AssetRecord => ({
  id: 'asset', projectId: 'project', name: '真实物品', status: 'AWAITING_REVIEW',
  units: 'mm', upAxis: 'Z', currentVersionId, versions,
});

test('overview never borrows a candidate or adopted history from another input generation', () => {
  const source = version('source', 'SOURCE'), input = version('input', 'CANONICAL', source.id);
  const current = asset([source, input, version('old', 'CANDIDATE', 'old-input')]);
  const selected = overviewGeometry({ ...current, adoptedVersionId: 'old' });
  assert.equal(selected.input?.id, 'input');
  assert.equal(selected.candidate, null);
  assert.equal(selected.patchFile, null);
});

test('current matching adopted candidate and patch remain bound to their actual input', () => {
  const input = version('input', 'CANONICAL', 'source');
  const adopted = version('adopted', 'CANDIDATE', input.id, 'ADOPTED');
  adopted.files.push(file('patch', 'patch'));
  const newer = version('zzz-candidate', 'CANDIDATE', input.id);
  const selected = overviewGeometry({ ...asset([input, adopted, newer]), adoptedVersionId: adopted.id });
  assert.equal(selected.candidate?.id, adopted.id);
  assert.equal(selected.patchFile?.id, 'patch');
  assert.equal(selected.inputFile?.id, 'input-model');
});

test('a fresh source may use only its own prepared canonical geometry and cannot show an unready repair', () => {
  const source = version('new-source', 'SOURCE'), old = version('old-input', 'CANONICAL', 'old-source');
  const prepared = version('prepared', 'CANONICAL', source.id);
  const selected = overviewGeometry(asset([source, old, prepared, version('repair', 'CANDIDATE', prepared.id, 'FAILED')], source.id));
  assert.equal(selected.input?.id, prepared.id);
  assert.equal(selected.candidate, null);
  const missing = overviewGeometry(asset([source, old], 'missing-version'));
  assert.equal(missing.inputFile, null);
});

test('raw source axis and normalized GLB coordinate scale match the existing workspace convention', () => {
  const raw = version('raw', 'SOURCE'); raw.sourceUpAxis = 'Z';
  const normalized = version('input', 'CANONICAL', 'raw');
  const record = asset([raw, normalized]);
  assert.deepEqual(overviewModelCoordinates(raw, raw.files[0], record), { upAxis: 'Z', coordinateScale: 1 });
  assert.deepEqual(overviewModelCoordinates(normalized, file('glb', 'canonical', 'GLB'), record), { upAxis: 'Y', coordinateScale: 1000 });
});

test('preview-only files or mismatched GLB/OBJ patch scales do not masquerade as primary geometry', () => {
  const input = version('input', 'CANONICAL', 'source'), candidate = version('candidate', 'CANDIDATE', input.id);
  candidate.files = [file('candidate-model', 'candidate', 'glb'), file('patch', 'patch', 'obj')];
  const selected = overviewGeometry(asset([input, candidate]));
  assert.equal(selected.candidateFile?.id, 'candidate-model');
  assert.equal(selected.patchFile, null);
  input.files = [file('thumbnail', 'preview', 'glb')];
  assert.equal(overviewGeometry(asset([input])).inputFile, null);
});
