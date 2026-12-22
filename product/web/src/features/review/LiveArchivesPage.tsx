import { Download, Pencil } from "lucide-react";
import { RepairParameterEvidence } from '../studio/RepairParameterEvidence';
import { archiveParameterEvidence } from '../studio/parameterEvidence';

import { useEffect, useState } from 'react';
import { displayName } from '../../domain/displayName';
import { StudioSelect } from '../../components/StudioSelect';
import { CopyIdButton } from '../../components/CopyIdButton';
import { TableSkeleton } from '../../components/Skeleton';
import { ModelThumbnail } from '../assets/AssetPreview';
import { ArchiveRowActions } from './ArchiveRowActions';
import './ArchiveIndex.css';
import type { ArchiveRecord as ArchiveView } from '../../types';
import { AppIcon } from '../../components/AppIcon';
import { liveApi } from '../production/api';
import type { Project } from '../production/types';
import { dateLabel, ErrorState, Modal, Pagination, Pending, useRefresh, useRemote } from '../production/ui';
import { WorkspacePages } from '../workspace/WorkspacePages';
import { ArchiveExportDialog } from './ArchiveExportDialog';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import { Notice } from '../production/ui';
import { evidencePresentation } from '../../domain/archiveEvidence';
import { ArchiveEvidencePanel, EvidenceStatusChip } from './ArchiveEvidencePanel';
import { exhibitApi } from '../exhibits/api';

/** The original archive cards render saved records; no second archive layout. */
export function LiveArchivesPage({ project, onAsset, onShowcase, onMake }: { onMake?: (id:string)=>void; project: Project; onAsset: (id: string) => void; onShowcase: (id: string) => void }) {
  const access = useDownloadAccess();
  const canReadArchive = access.allowed('ARCHIVE');
  const [query, setQuery] = useState(''), [search, setSearch] = useState(''), [page, setPage] = useState(1), [selected, setSelected] = useState('');
  const [status, setStatus] = useState('');
  const [exportId, setExportId] = useState('');
  useEffect(() => { const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(1); }, 250); return () => window.clearTimeout(timer); }, [query]);
  const archives = useRemote(`${project.id}|${search}|${status}|${page}`, () => liveApi.archives(project.id, search, page, 8, status));
  useRefresh(archives.reload, canReadArchive && !archives.error && !!archives.data?.items.some(record => evidencePresentation(record.evidenceStatus).pending), 5000);
  const rows: ArchiveView[] = (archives.data?.items ?? []).map(record => ({
    id: record.id, assetId: record.assetId, assetTitle: displayName(record.assetName ?? '') || record.assetId.slice(0, 12),
    adoptedVersion: (record.candidateVersionId || record.versionId)?.slice(0, 8) || '—',
    reportId: '见归档关联报告', reviewer: record.adoptedBy || record.createdBy || '见人员决定记录',
    decisionDate: dateLabel(record.createdAt), notes: '已固定输入、方案、候选与人员决定，之后的处理不会覆盖此归档。',
    fileSize: '文件大小见模型详情',
  }));
  return <>
    <WorkspacePages screen="s13" archives={rows} onNavigate={() => {}} onSelectAssetAndNavigate={onAsset}
      connection={{
        archiveTotal: archives.data?.total ?? 0,
        feedback: archives.error ? <ErrorState error={archives.error} retry={archives.reload} /> : !archives.data ? <TableSkeleton rows={5} label="正在读取归档记录" /> : undefined,
        toolbar: <div className="archive-tools"><label className="archive-search kin-search-surface"><AppIcon name="search" size={16}/><input type="search" maxLength={200} placeholder="搜索资产或归档编号" aria-label="搜索归档" value={query} onChange={e=>setQuery(e.target.value)}/></label>
          <StudioSelect value={status} aria-label="存证状态" placeholder="全部存证状态" onValueChange={v=>{setStatus(v);setPage(1)}} options={[{value:'',label:'全部存证状态'}, ...['CONFIRMED','PENDING','PROCESSING','FAILED','NOT_REQUESTED'].map(value=>({value,label:evidencePresentation(value).label}))]}/></div>,
        renderArchiveCover: row => { const id = archives.data?.items.find(a=>a.id===row.id)?.previewFileId; return <ModelThumbnail name={row.assetTitle} allowed={access.projectId===project.id && access.allowed('CANDIDATE')} file={id ? {id,contentUrl:'/api/v1/files/'+encodeURIComponent(id)+'/content'} : null}/>; },
        renderArchiveStatus: record => <EvidenceStatusChip status={archives.data?.items.find(item => item.id === record.id)?.evidenceStatus} />,
        onOpenArchive: canReadArchive ? onShowcase : undefined,
        renderArchiveActions: record => <ArchiveRowActions id={record.id} title={record.assetTitle} allowed={canReadArchive} reason={access.reason('ARCHIVE')} open={()=>setSelected(record.id)} files={()=>onAsset(record.assetId)} download={()=>setExportId(record.id)}
          creationAction={onMake && canReadArchive && access.projectId === project.id && access.allowed('CANDIDATE') && (
            <ArchiveCreationAction key={`${access.cacheKey}|${record.id}`} id={record.id} onMake={onMake} />
          )} />,
        footer: archives.data ? <Pagination page={page} size={8} total={archives.data.total} change={setPage} /> : undefined,
      }} />
    {selected && <ArchiveDetail id={selected} onClose={() => setSelected('')} onAsset={onAsset} onChanged={archives.reload} onExport={() => { setExportId(selected); setSelected(''); }} />}
    {exportId && <ArchiveExportDialog archiveId={exportId} onClose={() => setExportId('')} />}
  </>;
}

function ArchiveCreationAction({ id, onMake }: { id: string; onMake: (id: string) => void }) {
  const catalogue = useRemote(id, () => exhibitApi.catalogue(id));
  if (!catalogue.data) return null;
  return <button type="button" className="archive-detail-link archive-create-link" onClick={() => onMake(id)}>
    <Pencil size={13} aria-hidden="true" />{catalogue.data.draft ? '继续创作' : '开始创作'}
  </button>;
}

export function ArchiveDetail({ id, onClose, onAsset, onExport, onChanged }: { id: string; onClose: () => void; onAsset: (id: string) => void; onExport: () => void; onChanged: () => void }) {
  const access = useDownloadAccess();
  const canReadArchive = access.allowed('ARCHIVE');
  const archive = useRemote(`${id}|${access.cacheKey}|${canReadArchive}`, () => canReadArchive ? liveApi.archive(id) : Promise.resolve(null));
  const template = archive.data?.manifest?.templateSnapshot as { name?: string; revision?: number } | undefined;
  return <Modal title="归档详情" wide onClose={onClose}>{!canReadArchive ? <Notice tone="info">{access.reason('ARCHIVE')}</Notice> : archive.error ? <ErrorState error={archive.error} retry={archive.reload} /> : !archive.data ? <Pending /> : <div className="flex flex-col gap-lg">
    <dl className="grid grid-cols-[100px_1fr] gap-sm font-body text-[13px] text-text-secondary"><dt className="text-text-muted">归档ID</dt><dd className="font-technical break-all inline-flex items-center gap-1">{archive.data.id}<CopyIdButton value={archive.data.id} label="复制归档编号" /></dd><dt className="text-text-muted">资产</dt><dd>{archive.data.assetName || archive.data.assetId}</dd><dt className="text-text-muted">采用版本</dt><dd className="font-technical break-all inline-flex items-center gap-1">{archive.data.candidateVersionId || archive.data.versionId || '—'}<CopyIdButton value={archive.data.candidateVersionId || archive.data.versionId} label="复制采用版本编号" /></dd><dt className="text-text-muted">归档时间</dt><dd>{dateLabel(archive.data.createdAt)}</dd><dt className="text-text-muted">采用人</dt><dd>{archive.data.adoptedBy || archive.data.createdBy || '见决定记录'}</dd></dl>
    <p className="font-caption text-[12px] text-text-muted">归档固定本次输入、方案、候选与决定，不随之后的模型处理覆盖。</p>
    {template && typeof template.name === 'string' && Number.isInteger(template.revision) && <p className="font-caption text-[12px] text-text-secondary">当时方案模板：{template.name} · r{template.revision}（归档快照，只读）</p>}
    {archive.data.manifest && <details className="rounded-sm bg-background border border-border-subtle p-md"><summary className="font-label text-[13px] text-primary cursor-pointer">查看保存的完整流程清单</summary><pre className="font-technical text-[12px] text-text-secondary whitespace-pre-wrap break-all max-h-[380px] overflow-auto mt-md">{JSON.stringify(archive.data.manifest, null, 2)}</pre></details>}
    <ArchiveEvidencePanel key={`${id}|${access.cacheKey}`} archiveId={id} onChanged={onChanged} />
    <RepairParameterEvidence approved {...archiveParameterEvidence(archive.data.manifest)} />
    <footer className="flex flex-wrap justify-end gap-sm"><button className="h-[36px] px-md rounded-[6px] bg-[#24282B] border border-[#33393E] text-text-primary font-label text-[13px]" onClick={() => { onAsset(archive.data!.assetId); onClose(); }}>查看模型文件</button><a className="h-[36px] px-md rounded-[6px] bg-[#24282B] border border-[#33393E] text-text-primary font-label text-[13px] inline-flex items-center gap-xs" href={`/api/v1/archives/${encodeURIComponent(id)}/manifest`} download><Download size={15} />下载流程清单</a><button type="button" className="h-[36px] px-md rounded-[6px] btn-primary-craft font-label text-[13px] inline-flex items-center gap-xs" onClick={onExport}><Download size={15} />下载完整归档包</button></footer>
  </div>}</Modal>;
}
