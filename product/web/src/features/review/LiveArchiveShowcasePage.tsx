import { ExhibitWorkspace } from '../exhibits/ExhibitWorkspace';
import { archivedExhibitFile, archivedExhibitName } from '../../domain/archiveShowcase';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import { liveApi } from '../production/api';
import type { Project } from '../production/types';
import { Empty, ErrorState, Notice, Pending, useRemote } from '../production/ui';
import { ArchiveShowcasePage } from './ArchiveShowcasePage';
import { useState } from 'react';
import { ArchiveDetail } from './LiveArchivesPage';
import { ArchiveExportDialog } from './ArchiveExportDialog';

export function LiveArchiveShowcasePage({ project, archiveId, studioAssetId, backLabelOverride, onBack, onAsset, editing, canEdit, admin, registerLeaveGuard, onEdit }: {
  editing:boolean; canEdit:boolean; admin:boolean; registerLeaveGuard:(fn:()=>boolean)=>()=>void; onEdit:(v:boolean)=>void;
  project: Project; archiveId: string; studioAssetId?: string; backLabelOverride?: string; onBack: () => void; onAsset: (id: string) => void;
}) {
  const access = useDownloadAccess();
  const [dialog, setDialog] = useState<'details' | 'export' | null>(null);
  const allowed = access.ready && access.projectId === project.id && access.allowed('ARCHIVE');
  const archive = useRemote(`${project.id}|${archiveId}|${access.cacheKey}|${allowed}`, () =>
    allowed && archiveId ? liveApi.archive(archiveId) : Promise.resolve(null));
  const backLabel = backLabelOverride ?? (studioAssetId ? '返回修复工作台' : '返回归档中心');
  const backAction = <button className="live-btn" onClick={onBack}>{backLabel}</button>;
  if (!archiveId) return <Empty title="未选择归档" action={backAction} />;
  if (!allowed) return <Notice tone="info">{access.reason('ARCHIVE')}</Notice>;
  if (archive.error) return <ErrorState error={archive.error} retry={archive.reload} />;
  if (!archive.data) return <Pending label="正在读取归档快照" />;
  if (archive.data.projectId !== project.id) return <Empty title="该归档不属于当前项目" action={backAction} />;
  if (studioAssetId && archive.data.assetId !== studioAssetId) return <Empty title="该归档不属于当前模型" action={backAction} />;
  const original = <ArchiveShowcasePage key={`${archiveId}|${access.cacheKey}`} archive={archive.data}
    file={archivedExhibitFile(archive.data)} canPreview={access.allowed('CANDIDATE')}
    previewReason={access.reason('CANDIDATE')} backLabel={backLabel} onBack={onBack} onAsset={() => onAsset(archive.data!.assetId)} onReload={archive.reload} />;
  if(!access.allowed('CANDIDATE')) return original;
  const source = archivedExhibitFile(archive.data);
  return <>
    <ExhibitWorkspace key={`${archiveId}|${access.cacheKey}`} archiveId={archiveId} archiveTitle={archivedExhibitName(archive.data)}
      originalUrl={source?.format.toLowerCase() === 'glb' ? source.contentUrl ?? null : null}
      sourceVersion={archive.data.candidateVersionId || archive.data.versionId || ''}
      original={original} admin={admin} registerLeaveGuard={registerLeaveGuard} editing={editing} canEdit={canEdit}
      onDetails={() => setDialog('details')} onEdit={onEdit} backLabel={backLabel} onBack={onBack}/>
    {dialog === 'details' && <ArchiveDetail id={archiveId} onClose={() => setDialog(null)} onAsset={onAsset}
      onChanged={archive.reload} onExport={() => setDialog('export')}/>}
    {dialog === 'export' && <ArchiveExportDialog archiveId={archiveId} onClose={() => setDialog(null)}/>}
  </>;
}
