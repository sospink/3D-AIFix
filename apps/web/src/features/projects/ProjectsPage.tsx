import { useState } from 'react';
import { ArrowUpRight, FolderOpen, Plus, Search, Users } from 'lucide-react';
import { liveApi } from '../production/api';
import type { Project, ProjectRole, Session } from '../production/types';
import { Confirm, Empty, ErrorState, FormSubmit, label, Modal, Notice, Pending, useRemote, useSubmit } from '../production/ui';
import { WorkspacePages } from '../workspace/WorkspacePages';
import { StudioSelect } from '../../components/StudioSelect';
import { canManageProject, projectArchived } from '../../domain/projectAccess';
import { DownloadPolicyPanel } from './DownloadPolicyPanel';

export function ProjectsPage({ projects, session, onSelect, reload, notify }: { projects: Project[]; session: Session; onSelect: (project: Project) => void; reload: () => void; notify: (text: string) => void }) {
  const [search, setSearch] = useState(''), [edit, setEdit] = useState<Project | 'new' | null>(null), [remove, setRemove] = useState<Project | null>(null);
  const [status, setStatus] = useState('ALL'), [lifecycle, setLifecycle] = useState<Project | null>(null), [details, setDetails] = useState<Project | null>(null);
  const visible = projects.filter(project => (status === 'ALL' || project.status === status) && `${project.name} ${project.description}`.toLowerCase().includes(search.toLowerCase()));
  const canEditCurrent = (id: string) => { const latest = projects.find(item => item.id === id); return !!latest && canManageProject(latest, session) && !projectArchived(latest); };
  return <WorkspacePages screen="s02" onNavigate={() => {}} onSelectAssetAndNavigate={() => {}} connection={{
    projects: visible.map(project => ({ id: project.id, name: project.name, description: project.description, lead: project.ownerUsername, updatedAt: project.createdAt ? new Date(project.createdAt).toLocaleDateString('zh-CN') : '—' })),
    headerActions: <button className="h-[40px] px-lg rounded-[6px] btn-primary-craft font-label text-[13px] inline-flex items-center gap-xs" onClick={() => setEdit('new')}><Plus size={16} />新建项目</button>,
    toolbar: <div className="live-toolbar"><label className="live-search"><Search size={16} /><input placeholder="搜索项目名称或说明" aria-label="搜索项目" value={search} onChange={e => setSearch(e.target.value)} /></label><StudioSelect aria-label="项目状态" value={status} onValueChange={setStatus} options={[{ value: 'ALL', label: '全部项目' }, { value: 'ACTIVE', label: '进行中' }, { value: 'ARCHIVED', label: '已归档 · 只读' }]} /><span className="live-muted">{visible.length} 个授权项目</span></div>,
    projectActions: row => { const project = projects.find(value => value.id === row.id)!; const archived = projectArchived(project); return <div className="live-button-row"><span className={`live-tag ${archived ? 'text-warning' : ''}`}>{archived ? '项目已归档 · 只读' : '项目进行中'}</span><span className="font-caption text-text-muted">{label(project.currentRole)}</span><button className="live-text-button" onClick={() => setDetails(project)}>详情</button>{canManageProject(project, session) && <>{!archived && <><button className="live-btn quiet" onClick={() => setEdit(project)}>编辑</button><button className="live-text-button danger" onClick={() => setRemove(project)}>删除</button></>}<button className="live-btn quiet" onClick={() => setLifecycle(project)}>{archived ? '恢复项目' : '归档项目'}</button></>}<button className="h-[34px] px-md rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] text-[#F0EEE9] font-label text-[12.5px] inline-flex items-center gap-sm" onClick={() => onSelect(project)}>{archived ? '查看历史' : '进入项目'}<ArrowUpRight size={15} /></button></div>; },
    feedback: !visible.length ? <Empty title={search || status !== 'ALL' ? '没有找到相符项目' : '创建首个项目'} action={<button className="live-btn secondary" onClick={() => search || status !== 'ALL' ? (setSearch(''), setStatus('ALL')) : setEdit('new')}>{search || status !== 'ALL' ? '清除筛选' : '新建项目'}</button>}>集中管理同一批物品的扫描文件、修复方案与评审。</Empty> : undefined,
    footer: <>{edit && <ProjectEditor value={edit} latestProject={edit === 'new' ? undefined : projects.find(item => item.id === edit.id)} readOnly={edit !== 'new' && !canEditCurrent(edit.id)} onClose={() => setEdit(null)} onSaved={project => { setEdit(null); reload(); notify(edit === 'new' ? '项目已创建' : '项目资料已保存'); if (edit === 'new') onSelect(project); }} />}
      {remove && <Confirm title="删除项目" disabled={!canEditCurrent(remove.id)} disabledReason="项目已归档或管理权限已变化，当前不能删除。" description={`将删除“${remove.name}”。已有模型、任务、资产归档或模板历史的项目不能删除；请使用项目归档保留记录。`} action="确认删除" danger onClose={() => setRemove(null)} onConfirm={async () => { await liveApi.deleteProject(remove.id); reload(); notify('项目已删除'); }} />}
      {lifecycle && <ProjectLifecycleDialog value={lifecycle} onClose={() => setLifecycle(null)} onSaved={() => { reload(); setLifecycle(null); notify(projectArchived(lifecycle) ? '项目已恢复' : '项目已归档，历史与下载仍可访问'); }} />}
      {details && <Modal title="项目详情" onClose={() => setDetails(null)}><dl className="live-definition"><dt>项目</dt><dd>{details.name}</dd><dt>状态</dt><dd>{projectArchived(details) ? '项目已归档 · 内容只读' : '进行中'}</dd><dt>说明</dt><dd>{details.description || '—'}</dd><dt>所有者 / 当前角色</dt><dd>{details.ownerUsername} / {label(details.currentRole)}</dd><dt>归档人 / 时间</dt><dd>{details.archivedBy || '—'} / {details.archivedAt ? new Date(details.archivedAt).toLocaleString('zh-CN') : '—'}</dd><dt>归档理由</dt><dd>{details.archiveReason || '—'}</dd><dt>项目版本</dt><dd>r{details.revision}</dd></dl><Notice tone="info">项目归档限制业务内容编辑；模型、方案、执行和已采用资产的历史仍可查看下载。项目所有者仍可管理成员权限。</Notice></Modal>}</>,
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
      try { const current = (await liveApi.projects()).find(project => project.id === value.id); if (!current) throw new Error('项目不存在或权限已变化'); setLatest(current); submit.setError('已读取最新项目版本。归档理由已保留，请核对当前状态后重试。'); } catch (error) { submit.setError(error instanceof Error ? error.message : '读取失败'); }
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
export function MembersPage({ project, session, notify, registerLeaveGuard }: { project: Project; session: Session; notify: (text: string) => void; registerLeaveGuard?: (guard: () => boolean) => () => void }) {
  const members = useRemote(project.id, () => liveApi.members(project.id));
  const [username, setUsername] = useState(''), [role, setRole] = useState<ProjectRole>('EDITOR'), [remove, setRemove] = useState<string | null>(null); const submit = useSubmit();
  const canManage = session.role === 'ADMIN' || project.currentRole === 'OWNER';
  return <section className="live-page"><header className="live-page-heading"><div><span className="live-eyebrow"><Users size={14} />{project.name}</span><h1>项目成员</h1><p>操作员负责模型与执行，评审员负责采用，访客仅能查看授权内容。</p></div></header>
    {canManage ? <form className="live-toolbar" onSubmit={event => submit.run(event, async () => { await liveApi.putMember(project.id, username.trim(), role); setUsername(''); members.reload(); notify('项目成员已更新'); })}>
      <label className="live-search"><input aria-label="已有团队用户名" placeholder="输入已有团队用户名" value={username} onChange={e => setUsername(e.target.value)} required maxLength={64} style={{ paddingLeft: 12 }} /></label><StudioSelect value={role} onValueChange={value => setRole(value as ProjectRole)} aria-label="新增成员角色" options={[{ value: 'EDITOR', label: '操作员' }, { value: 'REVIEWER', label: '评审员' }, { value: 'VIEWER', label: '访客' }]} /><FormSubmit busy={submit.busy}>添加或更新成员</FormSubmit>
    </form> : <Notice tone="info">你可以查看成员权限；只有项目所有者和团队管理员可以修改。</Notice>}
    {submit.error && <Notice>{submit.error}</Notice>}
    {members.error ? <ErrorState error={members.error} retry={members.reload} /> : members.loading && !members.data ? <Pending /> : <div className="live-table-wrap"><table className="live-table"><thead><tr><th>成员</th><th>项目角色</th><th>操作</th></tr></thead><tbody>{members.data?.map(member => <tr key={member.username}><td><span className="live-row-title">{member.displayName || member.username}</span><span className="live-row-subtitle">{member.username}</span></td><td>{label(member.role)}</td><td>{canManage && member.role !== 'OWNER' ? <div className="live-button-row"><button className="live-text-button" onClick={() => { setUsername(member.username); setRole(member.role); }}>修改角色</button><button className="live-text-button danger" onClick={() => setRemove(member.username)}>移除</button></div> : <span className="live-muted">{member.role === 'OWNER' ? '所有者受保护' : '只读'}</span>}</td></tr>)}</tbody></table></div>}
    <DownloadPolicyPanel project={project} session={session} notify={notify} registerLeaveGuard={registerLeaveGuard} />
    {remove && <Confirm title="移除项目成员" description={`移除 ${remove} 的项目访问权限，其其他项目和团队账号不受影响。`} action="确认移除" danger onClose={() => setRemove(null)} onConfirm={async () => { await liveApi.deleteMember(project.id, remove); members.reload(); notify('项目成员已移除'); }} />}
  </section>;
}
