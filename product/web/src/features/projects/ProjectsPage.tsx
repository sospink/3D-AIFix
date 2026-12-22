import { useEffect, useState } from 'react';
import { displayName } from '../../domain/displayName';
import { ArrowUpRight, FolderOpen, Plus } from 'lucide-react';
import { liveApi } from '../production/api';
import type { Project, Session } from '../production/types';
import { Confirm, Empty, ErrorState, FormSubmit, label, Modal, Notice, Pagination, Pending, useRemote, useSubmit } from '../production/ui';
import { WorkspacePages } from '../workspace/WorkspacePages';
import { ToolbarSearch } from '../../components/ToolbarSearch';
import { CopyIdButton } from '../../components/CopyIdButton';
import { SlidingTabs } from '../../components/SlidingTabs';
import { ProjectActions, ProjectCover, ProjectNumbers } from './ProjectListParts';
import './ProjectGallery.css';
import { canManageProject, projectArchived } from '../../domain/projectAccess';

export function ProjectsPage({ session, onSelect, reload: reloadNavigation, notify }: { session: Session; onSelect: (project: Project) => void; reload: () => void; notify: (text: string) => void }) {
  const [search, setSearch] = useState(''), [edit, setEdit] = useState<Project | 'new' | null>(null), [remove, setRemove] = useState<Project | null>(null);
  const [status, setStatus] = useState('ALL'), [lifecycle, setLifecycle] = useState<Project | null>(null), [details, setDetails] = useState<Project | null>(null);
  const [page, setPage] = useState(1), [query, setQuery] = useState('');
  const size = 12;
  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  const result = useRemote(JSON.stringify([session.username, query, status, page]), () => liveApi.projectPage(query, status, page, size));
  const visible = result.data?.items ?? [];
  const total = result.data?.total ?? 0;
  const reload = () => { result.reload(); reloadNavigation(); };
  const canEditCurrent = (id: string) => { const latest = visible.find(item => item.id === id); return !!latest && canManageProject(latest, session) && !projectArchived(latest); };
  return <WorkspacePages screen="s02" onNavigate={() => {}} onSelectAssetAndNavigate={() => {}} connection={{
    projects: visible.map(project => ({ id: project.id, name: displayName(project.name), description: displayName(project.description), lead: project.ownerUsername, updatedAt: project.createdAt ? new Date(project.createdAt).toLocaleDateString('zh-CN') : '—' })),
    headerActions: <button className="h-[40px] px-lg rounded-[6px] btn-primary-craft font-label text-[13px] inline-flex items-center gap-xs" onClick={() => setEdit('new')}><Plus size={16} />新建项目</button>,
    projectTotal: total,
    toolbar: <div className="project-toolbar kin-filter-toolbar"><ToolbarSearch className="project-search" placeholder="搜索项目" aria-label="搜索项目名称或说明" maxLength={200} value={search} onChange={e=>setSearch(e.target.value)}/><SlidingTabs value={status} onChange={value => {setPage(1);setStatus(value);}} ariaLabel="项目状态" fullWidth={false} showAmberDot={false} items={[{id:'ALL',label:'全部'},{id:'ACTIVE',label:'进行中'},{id:'ARCHIVED',label:'已归档'}]}/>{(search||status!=='ALL')&&<small>{total} 个匹配</small>}</div>,
    projectCover: row => <ProjectCover project={visible.find(p=>p.id===row.id)!} session={session}/>,
    projectDetails: row => setDetails(visible.find(p=>p.id===row.id)??null),
    projectStatus: row => visible.find(p=>p.id===row.id)?.status==='ARCHIVED'?<span className="archived">已归档 · 只读</span>:<span>进行中</span>,
    projectActions: row => {const project=visible.find(p=>p.id===row.id)!;return <ProjectActions project={project} session={session} enter={()=>onSelect(project)} details={()=>setDetails(project)} edit={()=>setEdit(project)} lifecycle={()=>setLifecycle(project)} remove={()=>setRemove(project)}/>},
    feedback: result.error ? <ErrorState error={result.error} retry={result.reload} /> : !result.data ? <Pending /> : total === 0 ? <Empty title={search || status !== 'ALL' ? '没有找到相符项目' : '创建首个项目'} action={<button className="live-btn secondary" onClick={() => search || status !== 'ALL' ? (setSearch(''), setStatus('ALL')) : setEdit('new')}>{search || status !== 'ALL' ? '清除筛选' : '新建项目'}</button>}>集中管理同一批物品的扫描文件、修复方案与评审。</Empty> : <Pagination page={page} size={size} total={total} change={setPage}/>,
    footer: <>{edit && <ProjectEditor value={edit} latestProject={edit === 'new' ? undefined : visible.find(item => item.id === edit.id)} readOnly={edit !== 'new' && !canEditCurrent(edit.id)} onClose={() => setEdit(null)} onSaved={project => { setEdit(null); reload(); notify(edit === 'new' ? '项目已创建' : '项目资料已保存'); if (edit === 'new') onSelect(project); }} />}
      {remove && <Confirm title="删除项目" disabled={!canEditCurrent(remove.id)} disabledReason="项目已归档或管理权限已变化，当前不能删除。" description={`将删除“${displayName(remove.name)}”。已有模型、任务、资产归档或模板历史的项目不能删除；请使用项目归档保留记录。`} action="确认删除" danger onClose={() => setRemove(null)} onConfirm={async () => { await liveApi.deleteProject(remove.id); reload(); notify('项目已删除'); }} />}
      {lifecycle && <ProjectLifecycleDialog value={lifecycle} onClose={() => setLifecycle(null)} onSaved={() => { reload(); setLifecycle(null); notify(projectArchived(lifecycle) ? '项目已恢复' : '项目已归档，历史与下载仍可访问'); }} />}
      {details && <Modal title="项目详情" onClose={() => setDetails(null)}><ProjectNumbers id={details.id}/><dl className="live-definition"><dt>项目</dt><dd>{displayName(details.name)}</dd><dt>项目编号</dt><dd className="inline-flex items-center justify-end gap-1">{details.id}<CopyIdButton value={details.id} label="复制项目编号" /></dd><dt>创建时间</dt><dd>{details.createdAt ? new Date(details.createdAt).toLocaleString('zh-CN') : '—'}</dd><dt>状态</dt><dd>{projectArchived(details) ? '项目已归档 · 内容只读' : '进行中'}</dd><dt>说明</dt><dd>{displayName(details.description) || '—'}</dd><dt>所有者 / 当前角色</dt><dd>{details.ownerUsername} / {label(details.currentRole)}</dd><dt>归档人 / 时间</dt><dd>{details.archivedBy || '—'} / {details.archivedAt ? new Date(details.archivedAt).toLocaleString('zh-CN') : '—'}</dd><dt>归档理由</dt><dd>{details.archiveReason || '—'}</dd><dt>项目版本</dt><dd>r{details.revision}</dd></dl><Notice tone="info">项目归档限制业务内容编辑；模型、方案、执行和已采用资产的历史仍可查看下载。项目所有者仍可管理成员权限。</Notice></Modal>}</>,
  }} />;
}
function ProjectLifecycleDialog({ value, onClose, onSaved }: { value: Project; onClose: () => void; onSaved: () => void }) {
  const restoring = projectArchived(value); const [latest, setLatest] = useState(value), [reason, setReason] = useState('');
  const submit = useSubmit();
  return <Modal title={restoring ? '恢复项目' : '归档项目'} onClose={() => { if (!submit.busy) onClose(); }}><form onSubmit={event => submit.run(event, async () => {
    if (restoring) await liveApi.restoreProject(value.id, latest.revision); else await liveApi.archiveProject(value.id, latest.revision, reason.trim());
    onSaved();
  })}><p className="live-muted">{restoring ? `恢复“${value.name}”后，有权限的成员可继续编辑和执行业务。` : `归档“${value.name}”后，停止新增、修复、评审与模板变更，保留全部历史和文件访问。存在活动任务时不能归档。`}</p>
    {!restoring && <label className="live-field">归档理由（可选）<textarea value={reason} maxLength={500} onChange={event => setReason(event.target.value)} disabled={submit.busy} rows={3} /></label>}
    {submit.error && <><Notice>{submit.error}</Notice><button type="button" className="live-text-button" disabled={submit.busy} onClick={async () => {
      try { const current = await liveApi.projectById(value.id); if (!current) throw new Error('项目不存在或权限已变化'); setLatest(current); submit.setError('已读取最新项目版本。归档理由已保留，请核对当前状态后重试。'); } catch (error) { submit.setError(error instanceof Error ? error.message : '读取失败'); }
    }}>重读项目状态，保留理由</button></>}
    <p className="live-muted">当前项目：{projectArchived(latest) ? '已归档' : '进行中'} · r{latest.revision}</p>
    <footer className="live-form-actions"><button type="button" className="live-btn secondary" onClick={onClose} disabled={submit.busy}>取消</button><FormSubmit busy={submit.busy} disabled={restoring !== projectArchived(latest)}>{restoring ? '确认恢复项目' : '确认归档项目'}</FormSubmit></footer>
  </form></Modal>;
}
function ProjectEditor({ value, latestProject, readOnly = false, onClose, onSaved }: { value: Project | 'new'; latestProject?: Project; readOnly?: boolean; onClose: () => void; onSaved: (project: Project) => void }) {
  const [name, setName] = useState(value === 'new' ? '' : value.name), [description, setDescription] = useState(value === 'new' ? '' : value.description); const submit = useSubmit();
  return <Modal title={value === 'new' ? '新建项目' : '编辑项目'} onClose={() => { if (!submit.busy) onClose(); }}><form onSubmit={event => submit.run(event, async () => {
    if (readOnly) throw new Error('项目已归档或权限已变化，不能修改资料。');
    const project = value === 'new' ? await liveApi.createProject(name.trim(), description.trim()) : await liveApi.updateProject(value.id, name.trim(), description.trim()); onSaved(project);
  })}><label className="live-field">项目名称<input required maxLength={120} value={name} onChange={e => setName(e.target.value)} autoFocus disabled={submit.busy || readOnly} /></label><label className="live-field">项目说明<textarea maxLength={2000} value={description} onChange={e => setDescription(e.target.value)} disabled={submit.busy || readOnly} placeholder="说明这批物品、采集来源或修复目标" /></label>
    {readOnly && <Notice tone="info">{latestProject && projectArchived(latestProject) ? '项目已归档' : '项目不存在或管理权限已变化'}，输入保留但暂不能保存。</Notice>}{submit.error && <Notice>{submit.error}</Notice>}<footer className="live-form-actions"><button type="button" className="live-btn secondary" onClick={onClose} disabled={submit.busy}>取消</button><FormSubmit busy={submit.busy} disabled={readOnly}>保存项目</FormSubmit></footer></form></Modal>;
}
