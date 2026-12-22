import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { exhibitApi } from '../features/exhibits/api';
import { ExhibitGenerationControl, stageLabel } from '../features/exhibits/ExhibitGenerationControl';
import { workingVersionApi } from '../features/studio/workingVersionApi';
import { visualObservationExcerpt } from '../features/studio/referenceVision';
import type { ExhibitStage } from '../features/exhibits/types';

test('generation discloses the actual request type and keeps old pending cloud jobs distinct', () => {
  const stage: ExhibitStage = { id: 'a', versionId: 'one', revision: 2, kind: 'MOTION',
    status: 'POLLING', createdAt: '2026-01-01T01:02:03Z', updatedAt: '2026-01-01T01:02:04Z' };
  const render = (preset: boolean) => renderToStaticMarkup(createElement(ExhibitGenerationControl,
    { preset, stage, kind: stage.kind, disabled: true, onGenerate: () => undefined }));
  assert.match(render(true), /云任务已暂停/);
  assert.doesNotMatch(render(true), /云端调用可能计费|云端正在生成/);
  assert.match(render(false), /云端调用可能计费/);
  assert.equal(stageLabel({ ...stage, preset: true }, false), '预置任务已暂停');
  assert.equal(stageLabel({ ...stage, preset: true, status: 'SUCCEEDED' }, false), '已完成');
  assert.equal(stageLabel({ ...stage, preset: true, status: 'PREPARING' }, true), '读取预置素材');
});

test('preset stage intent and the selected scan use authorized, revision-bound same-origin endpoints', async () => {
  const before = globalThis.fetch;
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  globalThis.fetch = async (path, init) => {
    if (String(path).endsWith('/auth/csrf')) return Response.json({ data: { headerName: 'X-CSRF', token: 'local' } });
    assert.equal(init?.credentials, 'same-origin');
    assert.equal(new Headers(init?.headers).get('X-CSRF'), 'local');
    writes.push({ path: String(path), body: JSON.parse(String(init?.body)) });
    return Response.json({ data: {} });
  };
  try {
    await workingVersionApi.assemble('model-a', 'input-v1', 'hand', 'assembly-1');
    await exhibitApi.generate({ id: 'draft', revision: 7 }, 'MOTION', '展陈旋转', 'motion-1', undefined, true);
    await exhibitApi.generate({ id: 'draft', revision: 7 }, 'MOTION', '前进', 'motion-2');
    await workingVersionApi.assemble('model-b', 'input-v2', undefined, 'assembly-2');
  } finally { globalThis.fetch = before; }
  assert.deepEqual(writes[0], { path: '/api/v1/assets/model-a/versions/input-v1/preset-assembly',
    body: { fragmentAssetId: 'hand', requestId: 'assembly-1' } });
  assert.equal(writes[1].path, '/api/v1/showcase-versions/draft/stages');
  assert.equal(writes[1].body.preset, true);
  assert.equal(writes[1].body.revision, 7);
  assert.ok(!('preset' in writes[2].body));
  assert.deepEqual(writes[3], { path: '/api/v1/assets/model-b/versions/input-v2/preset-assembly',
    body: { requestId: 'assembly-2' } });
});

test('preset descriptions retain their provenance when quoted in a plan', () => {
  const excerpt = visualObservationExcerpt({ observations: ['核对断面'], uncertainties: [], limitations: ['未实测'] }, 1600, true);
  assert.match(excerpt, /预置演示说明/);
  assert.doesNotMatch(excerpt, /AI可见观察/);
});
