import { Download } from 'lucide-react';
import { apiRequest } from '../../shared/api/client';
import { bytesLabel, useRemote } from '../production/ui';
import './ModelFiles.css';

interface ModelFile {
  fileId: string;
  format: string;
  bytes: number;
  faces: number | null;
  downloadUrl: string;
}
interface ModelInventory {
  delivery: ModelFile | null;
  textureSource: ModelFile | null;
  display: ModelFile | null;
}

export function ExhibitModelFiles({ archiveId, exhibitId, purpose }: {
  archiveId: string;
  exhibitId?: string;
  purpose: 'texture' | 'download' | 'export';
}) {
  const path = `/archives/${encodeURIComponent(archiveId)}/model-files` +
    (exhibitId ? `?exhibitId=${encodeURIComponent(exhibitId)}` : '');
  const inventory = useRemote(path, () => apiRequest<ModelInventory>(path));
  if (inventory.error) return <p className="text-caption text-text-muted">模型规格读取失败。<button className="live-text-button" onClick={inventory.reload}>重新读取</button></p>;
  if (!inventory.data) return <p className="text-caption text-text-muted" role="status">正在读取模型规格…</p>;
  const { delivery, textureSource, display } = inventory.data;
  const texture = purpose === 'texture';
  const rows = [
    { file: texture ? textureSource : display, name: texture ? '材质生成用展示模型' : '展示模型', use: texture ? '生成贴图时使用此几何' : '展厅预览与演示' },
    { file: delivery, name: '完整修复原件', use: '归档交付与几何复核' },
  ];
  return <div className="exhibit-model-files" aria-label="展示与交付模型">
    {rows.map(({ file, name, use }) => <div className="exhibit-model-file" key={name}>
      <div><strong>{name}</strong><small>{use}</small></div>
      {file ? <><span>{file.format.toUpperCase()} · {file.faces == null ? '面数未测' : `${file.faces.toLocaleString('zh-CN')} 面`} · {bytesLabel(file.bytes)}</span>
        <a href={file.downloadUrl} download={`${name}.${file.format}`} aria-label={`下载${name}`}><Download size={14} aria-hidden="true" />下载</a></>
        : <span>此归档未登记对应文件</span>}
    </div>)}
  </div>;
}
