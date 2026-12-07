import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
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

/** The original archive cards render saved records; no second archive layout. */
export function LiveArchivesPage({ project, onAsset, onShowcase }: { project: Project; onAsset: (id: string) => void; onShowcase: (id: string) => void }) {
  const access = useDownloadAccess();
  const canReadArchive = access.allowed('ARCHIVE');
  const [query, setQuery] = useState(''), [search, setSearch] = useState(''), [page, setPage] = useState(1), [selected, setSelected] = useState('');
  const [exportId, setExportId] = useState('');
  useEffect(() => { const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(1); }, 250); return () => window.clearTimeout(timer); }, [query]);
  const archives = useRemote(`${project.id}|${search}|${page}`, () => liveApi.archives(project.id, search, page, 20));
  useRefresh(archives.reload, canReadArchive && !archives.error && !!archives.data?.items.some(record => evidencePresentation(record.evidenceStatus).pending), 5000);
  const rows: ArchiveView[] = (archives.data?.items ?? []).map(record => ({
    id: record.id, assetId: record.assetId, assetTitle: record.assetName?.replaceAll('验收', '').trim() || record.assetId.slice(0, 12),
    adoptedVersion: (record.candidateVersionId || record.versionId)?.slice(0, 12) || '见流程清单',
    reportId: '见归档关联报告', reviewer: record.adoptedBy || record.createdBy || '见人员决定记录',
    decisionDate: dateLabel(record.createdAt), notes: '已固定输入、方案、候选与人员决定，之后的处理不会覆盖此归档。',
    fileSize: '文件大小见模型详情',
  }));
  return <>
    <WorkspacePages screen="s13" archives={rows} onNavigate={() => {}} onSelectAssetAndNavigate={onAsset}
      connection={{
        archiveTotal: archives.data?.total ?? 0,
        feedback: archives.error ? <ErrorState error={archives.error} retry={archives.reload} /> : !archives.data ? <Pending /> : undefined,
        toolbar: <label className="relative self-start"><AppIcon name="search" size={15} className="absolute left-[11px] top-1/2 -translate-y-1/2 text-text-muted" /><input className="h-[36px] w-[280px] pl-[34px] pr-sm bg-[#1A1D20] border border-[#33393E] rounded-[6px] font-body text-[13px] text-text-primary" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索资产或归档记录…" aria-label="搜索归档" /></label>,
        renderArchiveStatus: record => <EvidenceStatusChip status={archives.data?.items.find(item => item.id === record.id)?.evidenceStatus} />,
        onOpenArchive: canReadArchive ? onShowcase : undefined,
        renderArchiveActions: record => <div className="flex flex-wrap items-center gap-md pt-sm"><button disabled={!canReadArchive} className="h-[32px] px-sm rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] font-label text-[12px] text-text-primary disabled:opacity-40" onClick={() => setSelected(record.id)}>归档详情</button><button className="font-caption text-[12px] text-primary hover:underline" onClick={() => onAsset(record.assetId)}>模型与文件</button>{canReadArchive ? <><a className="inline-flex items-center gap-xs font-caption text-[12px] text-text-secondary hover:text-primary" href={`/api/v1/archives/${encodeURIComponent(record.id)}/manifest`} download><Download size={14} />下载流程清单</a><button type="button" className="inline-flex items-center gap-xs font-caption text-[12px] text-primary hover:underline" onClick={() => setExportId(record.id)}><Download size={14} />下载完整归档包</button></> : <span className="text-[12px] text-text-muted">{access.reason('ARCHIVE')}</span>}</div>,
        footer: archives.data ? <Pagination page={page} size={20} total={archives.data.total} change={setPage} /> : undefined,
      }} />
    {selected && <ArchiveDetail id={selected} onClose={() => setSelected('')} onAsset={onAsset} onChanged={archives.reload} onExport={() => { setExportId(selected); setSelected(''); }} />}
    {exportId && <ArchiveExportDialog archiveId={exportId} onClose={() => setExportId('')} />}
  </>;
}

function ArchiveDetail({ id, onClose, onAsset, onExport, onChanged }: { id: string; onClose: () => void; onAsset: (id: string) => void; onExport: () => void; onChanged: () => void }) {
  const access = useDownloadAccess();
  const canReadArchive = access.allowed('ARCHIVE');
  const archive = useRemote(`${id}|${access.cacheKey}|${canReadArchive}`, () => canReadArchive ? liveApi.archive(id) : Promise.resolve(null));
  const template = archive.data?.manifest?.templateSnapshot as { name?: string; revision?: number } | undefined;
  return <Modal title="归档详情" wide onClose={onClose}>{!canReadArchive ? <Notice tone="info">{access.reason('ARCHIVE')}</Notice> : archive.error ? <ErrorState error={archive.error} retry={archive.reload} /> : !archive.data ? <Pending /> : <div className="flex flex-col gap-lg">
    <dl className="grid grid-cols-[100px_1fr] gap-sm font-body text-[13px] text-text-secondary"><dt className="text-text-muted">归档ID</dt><dd className="font-technical break-all">{archive.data.id}</dd><dt className="text-text-muted">资产</dt><dd>{archive.data.assetName || archive.data.assetId}</dd><dt className="text-text-muted">采用版本</dt><dd className="font-technical break-all">{archive.data.candidateVersionId || archive.data.versionId || '—'}</dd><dt className="text-text-muted">归档时间</dt><dd>{dateLabel(archive.data.createdAt)}</dd><dt className="text-text-muted">采用人</dt><dd>{archive.data.adoptedBy || archive.data.createdBy || '见决定记录'}</dd></dl>
    <p className="font-caption text-[12px] text-text-muted">归档固定本次输入、方案、候选与决定，不随之后的模型处理覆盖。</p>
    {template && typeof template.name === 'string' && Number.isInteger(template.revision) && <p className="font-caption text-[12px] text-text-secondary">当时方案模板：{template.name} · r{template.revision}（归档快照，只读）</p>}
    {archive.data.manifest && <details className="rounded-sm bg-background border border-border-subtle p-md"><summary className="font-label text-[13px] text-primary cursor-pointer">查看保存的完整流程清单</summary><pre className="font-technical text-[12px] text-text-secondary whitespace-pre-wrap break-all max-h-[380px] overflow-auto mt-md">{JSON.stringify(archive.data.manifest, null, 2)}</pre></details>}
    <ArchiveEvidencePanel key={`${id}|${access.cacheKey}`} archiveId={id} onChanged={onChanged} />
    <footer className="flex flex-wrap justify-end gap-sm"><button className="h-[36px] px-md rounded-[6px] bg-[#24282B] border border-[#33393E] text-text-primary font-label text-[13px]" onClick={() => { onAsset(archive.data!.assetId); onClose(); }}>查看模型文件</button><a className="h-[36px] px-md rounded-[6px] bg-[#24282B] border border-[#33393E] text-text-primary font-label text-[13px] inline-flex items-center gap-xs" href={`/api/v1/archives/${encodeURIComponent(id)}/manifest`} download><Download size={15} />下载流程清单</a><button type="button" className="h-[36px] px-md rounded-[6px] btn-primary-craft font-label text-[13px] inline-flex items-center gap-xs" onClick={onExport}><Download size={15} />下载完整归档包</button></footer>
  </div>}</Modal>;
}
