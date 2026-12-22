import { Download } from 'lucide-react';
import { displayName } from '../../domain/displayName';
import { modelDownloadCategory } from '../../domain/downloadPolicy';
import { workingSourceEligible, WORKING_OPERATION_LABELS } from '../../domain/workingVersions';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import { contentUrl } from '../production/api';
import type { AssetRecord, AssetVersion } from '../production/types';
import { useStudioHistory } from './StudioHistory';
import { bytesLabel, label, Modal, Notice } from '../production/ui';
import type { WorkingVersionOperation } from './workingVersionTypes';

interface Props {
  asset: AssetRecord; projectName: string; writable: boolean; canRemove: boolean;
  blockedReason?: string;
  onClose: () => void; onRename: () => void; onNewSource: () => void; onRemove: () => void;
  onDerive: (operation: WorkingVersionOperation, versionId: string) => void;
}
export function AssetVersionFilesDialog({ asset, projectName, writable, canRemove, blockedReason, onClose, onRename, onNewSource, onRemove, onDerive }: Props) {
  const access = useDownloadAccess();
  const versions = useStudioHistory<AssetVersion>(asset.id, 'files', asset.currentVersionId);
  return <Modal title="版本与资料" wide onClose={onClose}>
    <dl className="live-definition"><dt>资产名称</dt><dd>{displayName(asset.name)}{writable && <button className="live-text-button" onClick={onRename}>修改</button>}</dd>
      <dt>项目</dt><dd>{displayName(projectName)}</dd><dt>源单位 / 方向</dt><dd>{asset.units} / {asset.upAxis}-Up</dd></dl>
    {writable ? <div className="live-button-row"><button type="button" className="live-btn secondary" disabled={!!blockedReason} onClick={onNewSource}>上传新的源版本</button>
      {canRemove && <button type="button" className="live-text-button danger" disabled={!!blockedReason || asset.status === 'ARCHIVED'} onClick={onRemove}>移除资产</button>}</div>
      : <p className="live-muted">当前角色或项目状态仅可查看历史版本和按权限下载文件。</p>}
    {blockedReason && <Notice tone="info">{blockedReason}</Notice>}
    <p className="live-muted">派生、预处理和恢复均建立独立工作输入，保留原始文件与已归档记录。完成后需要重新标记边界和规划。</p>
    {versions.items.map(version => <section className="live-section" key={version.id}>
      <div className="live-section-header"><h2>{label(version.kind)} {version.id === asset.currentVersionId && <span className="live-tag">当前</span>}</h2><span className="live-muted">{version.id.slice(0, 12)} · {label(version.status)}</span></div>
      {writable && <div className="live-button-row">
        {(['CONTINUE_REPAIR', 'RESTORE_INPUT', 'PREPROCESS'] as const).filter(operation =>
          workingSourceEligible(version, operation) && (operation !== 'RESTORE_INPUT' || version.id !== asset.currentVersionId)).map(operation =>
          <button type="button" className="live-btn quiet" key={operation}
            disabled={!!blockedReason || !access.allowed(version.kind === 'SOURCE' ? 'SOURCE' : version.kind === 'CANDIDATE' ? 'CANDIDATE' : 'WORKING')}
            title={!access.allowed(version.kind === 'SOURCE' ? 'SOURCE' : version.kind === 'CANDIDATE' ? 'CANDIDATE' : 'WORKING') ? '当前文件访问策略不允许读取这个来源版本。' : blockedReason}
            onClick={() => onDerive(operation, version.id)}>{WORKING_OPERATION_LABELS[operation]}</button>)}
      </div>}
      {version.status === 'ANALYZING' && <p className="live-muted" role="status">新工作输入正在处理，发布分析前不能继续派生或规划。</p>}
      {(version.kind === 'CANONICAL' && !version.analysis && ['ANALYZING', 'FAILED'].includes(version.status) ? [] : version.files).map(file => {
        const category = modelDownloadCategory(version, file), allowed = access.allowed(category);
        return <div className="live-list-row" key={file.id}><div><strong>{file.name}</strong><small>{file.role} · {bytesLabel(file.byteSize)} · SHA256 {file.sha256.slice(0, 16)}…</small>{!allowed && <small>{access.reason(category)}</small>}</div>
          {allowed ? <a className="live-icon" aria-label={`下载 ${file.name}`} href={contentUrl(file.contentUrl)} download={file.name}><Download size={17} /></a>
            : <button type="button" className="live-icon" disabled aria-label={`${file.name} 文件访问受限`} title={access.reason(category)}><Download size={17} /></button>}</div>;
      })}
    </section>)}{versions.controls}
  </Modal>;
}
