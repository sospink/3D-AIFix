import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { allDownloadRules, downloadDeniedMessage, type DownloadCategory, type DownloadPolicy } from '../../domain/downloadPolicy';
import { DownloadPolicyContext } from '../projects/DownloadPolicyProvider';
import { AssetPreview } from '../assets/AssetPreview';
import { ModelViewport } from '../production/ModelViewport';
import { RepairContextPanel, type RepairContextBinding } from './RepairContextPanel';
import type { AssetRecord, ModelFile } from '../production/types';
const file: ModelFile = { id: 'file-1', name: 'secret-preview.glb', format: 'glb', role: 'preview', byteSize: 400, sha256: 'a'.repeat(64), contentUrl: '/api/v1/files/secret-file/content' };
function boundary(children: React.ReactNode, allow: Partial<Record<DownloadCategory, boolean>> = {}) {
  const rules = allDownloadRules(true), effective = { ...rules.VIEWER, WORKING: false, REFERENCE: false, ...allow };
  const policy: DownloadPolicy = { projectId: 'p', revision: 2, rules, currentRole: 'VIEWER', effective, canManage: false, updatedAt: null, updatedBy: null };
  return <DownloadPolicyContext.Provider value={{ policy, ready: true, loading: false, error: null, projectId: 'p', cacheKey: 'test-viewer-r2',
    allowed: category => effective[category], reason: downloadDeniedMessage, reload: async () => {} }}>{children}</DownloadPolicyContext.Provider>;
}
test('denied model and raster preview render a clear restriction without a canvas or source URL', () => {
  const asset = { id: 'a', projectId: 'p', name: '受限物品', currentVersionId: 'v1', versions: [{ id: 'v1', kind: 'CANONICAL', files: [file] }] } as AssetRecord;
  const html = renderToStaticMarkup(boundary(<><AssetPreview asset={asset} /><ModelViewport file={file} category="WORKING" viewportId="denied-view" /></>));
  assert.match(html, /工作模型/); assert.match(html, /文件访问策略/);
  assert.doesNotMatch(html, /<canvas|<img|secret-file\/content|secret-preview\.glb/);
});
test('denied reference images retain human descriptions but emit no image or download URL', () => {
  const binding: RepairContextBinding = { bundle: { assetVersionId: 'v1', revision: 1, readOnly: true,
    selectionContext: { assetVersionId: 'v1', revision: 1, selections: [], protectionNote: '', preserveObservedGeometry: true, source: 'USER_PROVIDED' },
    references: [{ id: 'ref', assetVersionId: 'v1', kind: 'IMAGE', title: '人工参考标题', description: '保留人工说明', dimensions: [], source: 'USER_PROVIDED', visualAnalysisPerformed: false,
      file: { id: 'image-file', name: 'reference.png', format: 'png', mimeType: 'image/png', byteSize: 200, sha256: 'b'.repeat(64), width: 10, height: 10, contentUrl: '/api/v1/reference-files/private-image/content' } }] },
    loading: false, busy: false, readOnly: true, error: '', boundaries: [], focused: 'OBSERVED', draft: null, onFocus: () => {}, onDraftChange: () => {}, onReload: () => {},
    onSave: async () => {}, onAdd: async () => {}, onEdit: async () => {}, onDelete: async () => {} };
  const html = renderToStaticMarkup(boundary(<RepairContextPanel binding={binding} />));
  assert.match(html, /人工参考标题/); assert.match(html, /参考图片/);
  assert.doesNotMatch(html, /<img|private-image\/content|下载原图/);
});
