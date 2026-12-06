import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReferenceVisionDialog } from './ReferenceVisionDialog';
import type { ReferenceVisionBinding } from './referenceVisionTypes';
import { DownloadPolicyContext } from '../projects/DownloadPolicyProvider';
import { allDownloadRules, downloadDeniedMessage, type DownloadCategory } from '../../domain/downloadPolicy';
const binding: ReferenceVisionBinding = { assetId: 'asset', projectId: 'project', versionId: 'version', username: 'test-user', revision: 3,
  references: [{ id: 'image', assetVersionId: 'version', kind: 'IMAGE', title: '私有参考图', description: '', dimensions: [], source: 'USER_PROVIDED', visualAnalysisPerformed: false,
    file: { id: 'image-file', name: 'private.png', format: 'png', mimeType: 'image/png', byteSize: 200, sha256: 'a'.repeat(64), width: 10, height: 10, contentUrl: '/api/v1/assets/asset/versions/version/references/image/content' } }],
  canRequest: true, canApply: true, canCancel: true, blockedReason: '',
  onApply: async () => {}, onOpen: () => {}, onDirtyChange: () => {}, onTaskChange: () => {}, onReloadContext: () => {} };
function access(children: React.ReactNode, images: boolean) {
  const effective = { ...allDownloadRules(true).OWNER, REFERENCE: images };
  return <DownloadPolicyContext.Provider value={{ policy: { projectId: 'project', revision: 0, currentRole: 'OWNER', effective, rules: allDownloadRules(true), canManage: true, updatedAt: null, updatedBy: null },
    ready: true, loading: false, error: null, projectId: 'project', cacheKey: 'image-boundary', allowed: (category: DownloadCategory) => effective[category], reason: downloadDeniedMessage, reload: async () => {} }}>{children}</DownloadPolicyContext.Provider>;
}
test('unknown image capability initially exposes no submission or consent controls even with file and edit rights', () => {
  const html = renderToStaticMarkup(access(<ReferenceVisionDialog binding={binding} initialReferenceId="image" onClose={() => {}} />, true));
  assert.match(html, /正在核对图像能力与数据去向/);
  assert.match(html, /本版本理解记录/);
  assert.doesNotMatch(html, /提交本次单图理解|以原请求号核对提交|type="checkbox"|<img/);
});
test('reference policy denial hides image observations and submission while offering a safe task cancellation route', () => {
  const html = renderToStaticMarkup(access(<ReferenceVisionDialog binding={binding} initialReferenceId="image" onClose={() => {}} />, false));
  assert.match(html, /参考图片/); assert.match(html, /修复任务/);
  assert.doesNotMatch(html, /私有参考图|private\.png|<img|type="checkbox"|原图 SHA|人工引用说明/);
});
