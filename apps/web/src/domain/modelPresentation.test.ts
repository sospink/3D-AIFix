import assert from 'node:assert/strict';
import test from 'node:test';
import { modelPresentationFile } from './modelPresentation';
import { modelDownloadCategory } from './downloadPolicy';
import type { AssetVersion, ModelFile } from '../features/production/types';

function file(id: string, role: string, format: string): ModelFile {
  return { id, role, format, name: `${id}.${format}`, byteSize: 100, sha256: id, contentUrl: `/api/v1/files/${id}/content` };
}
function version(kind: AssetVersion['kind'], files: ModelFile[]): AssetVersion {
  return { id: 'v1', kind, status: 'READY', files };
}
test('working and candidate views prefer their embedded GLB instead of geometry-only OBJ', () => {
  const working = version('CANONICAL', [file('geometry', 'canonical', 'obj'), file('visual', 'preview', 'glb')]);
  assert.equal(modelPresentationFile(working)?.id, 'visual');
  const candidate = version('CANDIDATE', [file('mesh', 'candidate', 'obj'), file('appearance', 'preview', 'glb'), file('patch', 'patch', 'obj')]);
  const chosen = modelPresentationFile(candidate)!;
  assert.equal(chosen.id, 'appearance');
  assert.equal(modelDownloadCategory(candidate, chosen), 'CANDIDATE');
  assert.equal(modelDownloadCategory(working, modelPresentationFile(working)!), 'WORKING');
});
test('source and legacy untextured geometry stay supported without loading patch or report as a model', () => {
  assert.equal(modelPresentationFile(version('SOURCE', [file('source', 'source', 'obj'), file('preview', 'preview', 'glb')]))?.id, 'source');
  assert.equal(modelPresentationFile(version('CANDIDATE', [file('candidate', 'candidate', 'obj')]))?.format, 'obj');
  assert.equal(modelPresentationFile(version('CANONICAL', [file('canonical', 'canonical', 'glb')]))?.format, 'glb');
  assert.equal(modelPresentationFile(version('CANDIDATE', [file('patch', 'patch', 'glb'), file('report', 'report', 'json')])), null);
  assert.equal(modelPresentationFile(null), null);
});
test('pending derived inputs never render retained source bytes as normalized working geometry', () => {
  const pending = { ...version('CANONICAL', [file('staging-original', 'canonical', 'obj')]), status: 'ANALYZING' };
  assert.equal(modelPresentationFile(pending), null);
  assert.equal(modelPresentationFile({ ...pending, status: 'FAILED' }), null);
});
test('opens the display GLB when the editable full-resolution candidate is also GLB', () => {
  const candidate = version('CANDIDATE', [file('large', 'candidate', 'glb'), file('small', 'preview', 'glb')]);
  assert.equal(modelPresentationFile(candidate)?.id, 'small');
});
