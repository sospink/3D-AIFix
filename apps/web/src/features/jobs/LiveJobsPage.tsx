import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { displayName } from '../../domain/displayName';
import { canEditProjectContent } from '../../domain/projectAccess';
import type { RepairRun, ScreenId } from '../../types';
import { AppIcon } from '../../components/AppIcon';
import { StudioSelect } from '../../components/StudioSelect';
import { liveApi } from '../production/api';
import type { Job, Project, Session } from '../production/types';
import { activeJob, Confirm, dateLabel, ErrorState, label, Pagination, Pending, useRefresh, useRemote } from '../production/ui';
import { ModelViewport } from '../production/ModelViewport';
import { modelDownloadCategory } from '../../domain/downloadPolicy';
import { WorkspacePages, type WorkspaceTaskEntry } from '../workspace/WorkspacePages';
import { RunDetailPage } from './RunDetailPage';
import { TaskFailureNotice } from '../production/TaskFailureNotice';
import { describeTaskFailure } from '../../domain/taskFailures';

export function workspaceTaskEntry(job: Job): WorkspaceTaskEntry {
  const type = job.type ?? job.taskType ?? job.task_type;
  return {
    id: job.id, assetId: job.assetId, assetTitle: displayName(job.assetName ?? '') || (job.assetId ? job.assetId.slice(0, 12) : '平台运行任务'),
    planId: job.planId?.slice(0, 8) || label(type), inputVersion: job.inputVersionId?.slice(0, 8) || '—',
    executionLocation: type === 'AGENT_PLAN' ? '修复 Agent 规划服务' : type === 'REFERENCE_VISION' ? 'Agent 图像观察服务' : 'CPU 几何 Worker',
    status: job.status,
  };
}

/** Only fetches, filters and dispatches. The original workspace table is retained. */
export function LiveJobsPage({ project, session, onAsset, onLibrary, notify }: {
  project: Project; session: Session; onAsset: (id: string, screen?: ScreenId) => void; onLibrary: () => void; notify: (text: string) => void;
}) {
  const [query, setQuery] = useState(''), [search, setSearch] = useState(''), [status, setStatus] = useState('');
  const [page, setPage] = useState(1), [detail, setDetail] = useState(''), [cancel, setCancel] = useState<Job | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(1); }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  const jobs = useRemote(`${project.id}|${search}|${status}|${page}`, () => liveApi.jobs(project.id, search, status, page, 20));
  useRefresh(jobs.reload, !!jobs.data?.items.some(job => activeJob(job.status)), 3000);
  const canEdit = canEditProjectContent(project, session);
  const records = new Map(jobs.data?.items.map(job => [job.id, job]) ?? []);
  if (detail) return <ConnectedRunDetail jobId={detail} canCancel={canEdit} onClose={() => setDetail('')} onAsset={onAsset} onChanged={jobs.reload} notify={notify} />;
  return <>
    <button type="button" className="live-page-back" onClick={onLibrary}><ArrowLeft size={15}/>返回资产库</button>
    <WorkspacePages screen="s14" onNavigate={() => {}} onSelectAssetAndNavigate={onAsset}
      connection={{
        tasks: jobs.data?.items.map(workspaceTaskEntry) ?? [], onRefresh: jobs.reload,
        feedback: jobs.error ? <ErrorState error={jobs.error} retry={jobs.reload} /> : jobs.loading && !jobs.data ? <Pending /> : undefined,
        toolbar: <div className="flex flex-wrap gap-sm items-center"><label className="relative"><AppIcon name="search" size={15} className="absolute left-[11px] top-1/2 -translate-y-1/2 text-text-muted" /><input className="kin-search-surface h-[36px] w-[260px] pl-[34px] pr-sm bg-[#1A1D20] border border-[#33393E] rounded-[6px] font-body text-[13px] text-text-primary" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索任务或资产…" aria-label="搜索任务" /></label><StudioSelect aria-label="任务状态筛选" className="h-[36px] px-md bg-[#1A1D20] border border-[#33393E] rounded-[6px] text-text-primary font-label text-[13px]" value={status} onValueChange={value => { setStatus(value); setPage(1); }} options={[{ value: '', label: '全部状态' }, ...['QUEUED', 'RUNNING', 'CANCEL_REQUESTED', 'COMPLETED', 'FAILED', 'CANCELLED'].map(value => ({ value, label: label(value) }))]} /></div>,
        renderTaskActions: row => {
          const job = records.get(row.id)!;
          return <div className="inline-flex flex-wrap items-center gap-sm"><button className="h-[30px] px-sm rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] font-label text-[12px] text-text-primary" onClick={() => setDetail(job.id)}>执行详情</button>{job.assetId && <button className="font-caption text-[12px] text-primary hover:underline" onClick={() => onAsset(job.assetId!)}>工作台</button>}{canEdit && activeJob(job.status) && <button className="font-caption text-[12px] text-error disabled:opacity-50" disabled={job.status === 'CANCEL_REQUESTED'} onClick={() => setCancel(job)}>{job.status === 'CANCEL_REQUESTED' ? '取消中' : '取消'}</button>}</div>;
        },
        footer: jobs.data ? <Pagination page={page} size={20} total={jobs.data.total} change={setPage} /> : undefined,
      }}
    />
    {cancel && <Confirm title="请求取消任务" description={`取消任务 ${cancel.id.slice(0, 12)}。执行中的任务需等待执行端确认，旧租约结果不会发布。`} action="确认取消任务" danger onClose={() => setCancel(null)} onConfirm={async () => { await liveApi.cancel(cancel.id); jobs.reload(); notify('取消请求已保存'); }} />}
  </>;
}

function decodedResult(job: Job): Record<string, unknown> | null {
  if (job.result) return job.result;
  try { return job.resultJson || job.result_json ? JSON.parse(job.resultJson || job.result_json!) : null; }
  catch { return null; }
}

export function ConnectedRunDetail({ jobId, canCancel, onClose, onAsset, onChanged, notify }: {
  jobId: string; canCancel: boolean; onClose: () => void; onAsset: (id: string, screen?: ScreenId) => void;
  onChanged: () => void; notify: (text: string) => void;
}) {
  const detail = useRemote(jobId, async () => {
    const job = await liveApi.job(jobId);
    const asset = job.assetId ? await liveApi.asset(job.assetId) : null;
    return { job, asset };
  });
  useRefresh(detail.reload, !!detail.data && activeJob(detail.data.job.status), 2500);
  const [cancel, setCancel] = useState(false);
  const data = detail.data;
  if (detail.error || !data) return <div className="flex-1 min-h-0 overflow-auto px-lg sm:px-xxl py-xl"><button className="font-label text-[13px] text-primary hover:underline mb-lg" onClick={onClose}>返回任务列表</button>{detail.error ? <ErrorState error={detail.error} retry={detail.reload} /> : <Pending />}</div>;
  const { job, asset } = data, result = decodedResult(job);
  const artifacts = (result?.artifacts ?? {}) as Record<string, string>;
  const versions = asset?.versions ?? [];
  const output = versions.find(version => version.kind === 'CANDIDATE' && version.taskId === job.id) ??
    versions.find(version => version.files.some(file => file.id === artifacts.candidate || file.id === artifacts.preview));
  const laterCandidate = job.status === 'FAILED' && job.inputVersionId ? versions
    .filter(version => version.kind === 'CANDIDATE' && version.sourceVersionId === job.inputVersionId &&
      !!version.taskId && !!version.createdAt && version.createdAt > (job.updatedAt ?? job.createdAt ?? '') &&
      asset?.tasks?.some(task => task.id === version.taskId && task.status === 'COMPLETED'))
    .sort((first, second) => (second.createdAt ?? '').localeCompare(first.createdAt ?? ''))[0] : undefined;
  const input = versions.find(version => version.id === job.inputVersionId);
  const hasCandidate = job.status === 'COMPLETED' &&
    (job.type ?? job.taskType ?? job.task_type) === 'REPAIR_MODEL' &&
    output?.kind === 'CANDIDATE';
  const preview = output?.files.find(file => file.role === 'preview') ?? input?.files.find(file => ['canonical', 'source'].includes(file.role)) ?? null;
  const created = new Date(job.createdAt ?? job.created_at ?? '').getTime(), updated = new Date(job.updatedAt ?? job.createdAt ?? '').getTime();
  const elapsed = Number.isFinite(created) ? Math.max(0, Math.floor(((activeJob(job.status) ? Date.now() : updated) - created) / 1000)) : 0;
  const run: RepairRun = {
    id: job.id, isDemo: false, assetId: asset?.id ?? '', assetTitle: asset ? displayName(asset.name) : label(job.type ?? job.task_type),
    planId: job.planId?.slice(0, 8) ?? '无独立方案', inputVersion: job.inputVersionId?.slice(0, 8) ?? '—',
    candidateFile: output?.files.find(file => file.role === 'candidate')?.name ?? '无候选产物',
    executionLocation: workspaceTaskEntry(job).executionLocation, elapsedSeconds: elapsed,
    status: activeJob(job.status) ? 'running' : job.status === 'COMPLETED' ? 'completed' : 'cancelled',
    stages: [
      { step: 1, title: '任务已入队', status: 'completed', elapsed: dateLabel(job.createdAt ?? job.created_at), detail: `服务端记录 ${job.id}` },
      { step: 2, title: label(job.type ?? job.taskType ?? job.task_type), status: job.status === 'RUNNING' ? 'running' : job.status === 'COMPLETED' ? 'completed' : 'queued', elapsed: label(job.status), detail: job.status === 'FAILED' ? describeTaskFailure(job.errorCode??job.error_code).title : `当前服务端状态：${label(job.status)}` },
      { step: 3, title: '执行结果发布', status: job.status === 'COMPLETED' ? 'completed' : 'queued', elapsed: job.status === 'COMPLETED' ? dateLabel(job.updatedAt) : '等待发布', detail: job.status === 'COMPLETED' ? '结果已保存。人员采用决定仍独立于执行状态。' : '尚无本次任务发布完成的结果。' },
    ],
  };
  return <div className="flex-1 min-h-0 flex overflow-hidden">
    <RunDetailPage asset={{ id: asset?.id ?? '', displayTitle: asset?.name ?? label(job.type ?? job.task_type), sourceType: '本地导入', candidateVersion: output?.kind === 'CANDIDATE' ? output.id.slice(0, 8) : '未生成', regionId: '以绑定方案为准' }}
      run={run} sharedCameraPose={null} onSharedCameraChange={() => {}} onCompleteRunNow={() => {}}
      onNavigate={() => { if (asset) { onAsset(asset.id); onClose(); } }}
      onCancelRun={() => setCancel(true)}
      connection={{
        statusLabel: label(job.status), canCancel: canCancel && activeJob(job.status) && job.status !== 'CANCEL_REQUESTED',
        templateLabel: job.templateSnapshot ? `当时模板：${job.templateSnapshot.name} · r${job.templateSnapshot.revision}（不可变快照）` : undefined,
        onBack: onClose,
        reviewLabel: hasCandidate ? '进入候选评审' : '返回资产工作台',
        hasCandidate,
        candidateStatusLabel: (job.type ?? job.taskType ?? job.task_type) === 'REPAIR_MODEL' ? '修复候选尚未发布' : '本任务不产生候选模型',
        sourceVersionLabel: input ? `${label(input.kind)} ${input.id.slice(0, 8)}` : '无模型输入',
        resultTitle: job.status === 'COMPLETED' ? `${label(job.type ?? job.task_type)}结果已保存` : `输入版本 ${job.inputVersionId?.slice(0, 8) ?? '—'} · ${label(job.status)}`,
        viewport: ({ resetSignal, onQuaternionChange }) => preview ? <ModelViewport file={preview} category={modelDownloadCategory(output?.files.some(file => file.id === preview.id) ? output : input ?? { kind: 'CANONICAL' }, preview)} viewportId={`job-${job.id}`} resetSignal={resetSignal} onQuaternion={onQuaternionChange} upAxis={input?.kind === 'SOURCE' ? input.sourceUpAxis ?? asset?.upAxis : 'Y'} coordinateScale={input?.kind === 'SOURCE' && preview.format.toLowerCase() !== 'glb' ? ({ mm: 1, cm: 10, m: 1000 }[input.sourceUnits ?? asset?.units ?? 'mm']) : 1} /> : <div className="h-full flex items-center justify-center text-text-muted font-body text-[13px]">当前任务没有可读取的三维文件产物。</div>,
        result: <>{laterCandidate && <p className="live-muted">同一输入在此后已生成候选 {laterCandidate.id.slice(0, 8)}。<button type="button" className="live-text-button" onClick={() => asset && onAsset(asset.id, 's10')}>查看最新候选</button></p>}
          {(job.errorCode || job.error_code) && <TaskFailureNotice code={job.errorCode || job.error_code}
          onRecover={asset ? () => {
            const recovery = describeTaskFailure(job.errorCode || job.error_code).recovery;
            onAsset(asset.id, recovery === 'ANALYSIS' ? 's07' : 's08'); onClose();
          } : undefined}
          recoveryLabel={asset ? describeTaskFailure(job.errorCode || job.error_code).recovery === 'ANALYSIS' ? '打开输入分析' : '打开工作台 · 版本与方案' : undefined} />}{result && <details className="rounded-sm bg-background border border-border-subtle p-sm"><summary className="font-label text-caption text-primary cursor-pointer">查看已保存的执行结果</summary><pre className="font-technical text-[11px] text-text-secondary whitespace-pre-wrap break-all mt-sm max-h-[260px] overflow-auto">{JSON.stringify(result, null, 2)}</pre></details>}</>,
      }} />
    {cancel && <Confirm title="请求取消任务" description="取消后旧租约不能发布结果。计算终止与状态确认可能需要少量时间。" action="确认取消任务" danger onClose={() => setCancel(false)} onConfirm={async () => { await liveApi.cancel(job.id); detail.reload(); onChanged(); notify('取消请求已保存'); }} />}
  </div>;
}
