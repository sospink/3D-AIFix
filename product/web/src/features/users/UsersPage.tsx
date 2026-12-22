import { useEffect, useState } from 'react';
import { displayName } from '../../domain/displayName';
import { Plus, Search, ShieldCheck, UserPlus, UserRound } from 'lucide-react';
import { StudioSelect } from '../../components/StudioSelect';
import { TableSkeleton } from '../../components/Skeleton';
import { liveApi } from '../production/api';
import type { Project, Session } from '../production/types';
import { Confirm, Empty, ErrorState, label, Notice, Pagination } from '../production/ui';
import { canManageProject } from '../../domain/projectAccess';
import { DownloadPolicyPanel } from '../projects/DownloadPolicyPanel';
import { DownloadPolicyProvider } from '../projects/DownloadPolicyProvider';
import { ExistingMemberDialog, PasswordReset, PersonnelEditor, ProjectGrantsEditor } from './PersonnelDialogs';
import { usePersonnel } from './usePersonnel';
import type { Person } from './personnelApi';
import './personnel.css';
import { AccountProjectGrants } from './AccountProjectGrants';
import { ProjectPickerDialog } from '../projects/ProjectPickerDialog';

interface Props {
  session: Session; initialProject?: Project;
  notify: (message: string) => void;
  registerLeaveGuard?: (guard: () => boolean) => () => void;
  guardProjectChange: (change: () => void) => void;
}
interface Confirmation { title: string; description: string; action: string; danger: boolean; run: () => Promise<void>; }

/** One personnel surface for account administration and scoped project membership. */
export function UsersPage({ session, initialProject, notify, registerLeaveGuard, guardProjectChange }: Props) {
  const admin = session.role === 'ADMIN';
  const [projectId, setProjectId] = useState(initialProject?.id ?? '');
  const [q, setQ] = useState(''), [search, setSearch] = useState('');
  const [role, setRole] = useState(''), [enabled, setEnabled] = useState(''), [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Person | 'new' | null>(null);
  const [reset, setReset] = useState<Person | null>(null), [grants, setGrants] = useState<Person | null>(null);
  const [adding, setAdding] = useState(false), [confirm, setConfirm] = useState<Confirmation | null>(null);
  const [pickingProject, setPickingProject] = useState(false);
  const [chosenProject, setChosenProject] = useState<Project | null>(null);
  const project = initialProject?.id === projectId ? initialProject : chosenProject?.id === projectId ? chosenProject : undefined;
  const manage = admin || !!project && canManageProject(project, session);
  const identity = `${session.username}|${session.role}|${project?.currentRole || ''}`;
  const users = usePersonnel(identity, { q: search, projectId, role, enabled, page });
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(q.trim()); setPage(1); }, 250);
    return () => window.clearTimeout(timer);
  }, [q]);
  useEffect(() => {
    setEditor(null); setReset(null); setGrants(null); setAdding(false); setConfirm(null);
  }, [identity, projectId]);
  const current = (username: string) => username.toLowerCase() === session.username.toLowerCase();
  const saved = (message: string) => {
    setEditor(null); setReset(null); setGrants(null); setAdding(false);
    users.reload(); notify(message);
  };
  if (!admin && !projectId) return <Empty title="暂无可访问的项目">获得项目授权后，可在此查看人员与权限。</Empty>;
  return <section className="live-page personnel-page">
    <header className="live-page-heading">
      <div><span className="live-eyebrow"><ShieldCheck size={14} />团队与项目协作</span><h1>人员与权限</h1>
        <p>{admin ? '统一管理账号、项目归属和角色，创建用户时一次完成授权。' : '查看当前项目成员；项目所有者可添加已有账号并调整项目角色。'}</p></div>
      <div className="live-button-row">
        {project && manage && <button className="live-btn secondary" onClick={() => setAdding(true)}><UserPlus size={15} />添加已有账号</button>}
        {admin && <button className="live-btn" onClick={() => setEditor('new')}><Plus size={16} />创建用户</button>}
      </div>
    </header>
    <div className="live-toolbar">
      <label className="live-search"><Search size={16} /><input aria-label="搜索用户名或姓名" placeholder="搜索账号或姓名" value={q} onChange={event => setQ(event.target.value)} /></label>
      <button type="button" className="live-btn secondary" aria-label="按项目筛选人员" onClick={() => setPickingProject(true)}>
        {project ? displayName(project.name) : '全部人员 · 所有项目'}</button>
      {pickingProject && <ProjectPickerDialog title="按项目筛选人员" allLabel={admin ? '全部人员 · 所有项目' : undefined} onClose={() => setPickingProject(false)}
        onSelect={selection => { setPickingProject(false); guardProjectChange(() => { setChosenProject(selection); setProjectId(selection?.id ?? ''); setPage(1); }); }}/>}
      <StudioSelect aria-label="按角色筛选人员" value={role} onValueChange={value => { setRole(value); setPage(1); }}
        options={[{ value: '', label: '全部角色' }, ...(admin ? [{ value: 'ADMIN', label: '平台管理员' }] : []), { value: 'OWNER', label: '项目所有者' }, { value: 'EDITOR', label: '操作员' }, { value: 'REVIEWER', label: '评审员' }, { value: 'VIEWER', label: '访客' }]} />
      <StudioSelect aria-label="按账号状态筛选" value={enabled} onValueChange={value => { setEnabled(value); setPage(1); }}
        options={[{ value: '', label: '全部状态' }, { value: 'true', label: '启用' }, { value: 'false', label: '停用' }]} />
    </div>
    {project?.status === 'ARCHIVED' && <Notice tone="info">项目内容已归档；成员授权及文件访问策略仍可维护。</Notice>}
    {!manage && <Notice tone="info">当前项目仅可查看人员；修改授权需要项目所有者或管理员权限。</Notice>}
    {users.error ? <ErrorState error={users.error} retry={users.reload} /> : users.loading ? <TableSkeleton rows={5} label="正在读取人员与项目授权" />
      : !users.data?.items.length ? <Empty title="没有符合条件的人员" action={<button className="live-btn secondary" onClick={() => { setQ(''); setRole(''); setEnabled(''); setPage(1); }}>清除搜索与角色筛选</button>}>可调整项目筛选{manage && '，或添加成员'}。</Empty> : <>
        <div className="live-table-wrap"><table className="live-table personnel-table">
          <thead><tr><th>人员</th><th>角色与所属项目</th><th>账号状态</th><th>操作</th></tr></thead>
          <tbody>{users.data.items.map(person => <tr key={person.username}>
            <td><span className="personnel-identity"><UserRound size={14} aria-hidden="true" /><span title={person.displayName || person.username}>{person.displayName || person.username}</span>{current(person.username) && <span className="live-tag">我</span>}</span><span className="live-row-subtitle personnel-username">{person.username}</span></td>
            <td><div className="personnel-assignments">
              {person.role === 'ADMIN' && <span className="live-tag">平台管理员 · 所有项目</span>}
              {person.assignments.slice(0, 3).map(item => <span key={item.projectId} className="personnel-assignment"><span title={item.projectName}>{item.projectName}</span><b>{label(item.role)}</b></span>)}
              {(person.assignmentCount ?? person.assignments.length) > 3 && <button type="button" className="live-text-button" onClick={() => setGrants(person)}>另 {(person.assignmentCount ?? person.assignments.length) - 3} 个项目</button>}
              {!person.assignments.length && person.role !== 'ADMIN' && <span className="live-muted">暂未分配项目</span>}
            </div></td>
            <td><span className={`live-status ${person.enabled ? 'success' : 'neutral'}`}><span className="live-status-dot" />{person.enabled ? '启用' : '停用'}</span></td>
            <td><div className="live-button-row">
              {manage && <button className="live-text-button" onClick={() => setGrants(person)}>项目授权</button>}
              {admin && <>
                <button className="live-text-button" onClick={() => setEditor(person)}>编辑资料</button>
                <button className="live-text-button" onClick={() => setReset(person)}>重置密码</button>
                <button className="live-text-button" disabled={current(person.username)} onClick={() => setConfirm({
                  title: person.enabled ? '停用账号' : '启用账号', action: person.enabled ? '确认停用' : '确认启用', danger: person.enabled,
                  description: `${person.enabled ? '停用' : '启用'} ${person.displayName || person.username}；停用后所有登录会话失效，项目授权记录保留。`,
                  run: async () => { await liveApi.updateUser(person.username, { enabled: !person.enabled }); saved('账号状态已更新'); },
                })}>{person.enabled ? '停用' : '启用'}</button>
                <button className="live-text-button danger" disabled={current(person.username)} onClick={() => setConfirm({
                  title: '删除用户', action: '确认删除', danger: true, description: `删除账号 ${person.username}，其项目成员关系同时移除；拥有项目的账号不能删除，可改为停用。`,
                  run: async () => { await liveApi.deleteUser(person.username); saved('用户已删除'); },
                })}>删除</button>
              </>}
              {!manage && <span className="live-muted">只读</span>}
            </div></td>
          </tr>)}</tbody>
        </table></div>
        <Pagination page={page} size={20} total={users.data.total} change={setPage} />
      </>}
    {project && <DownloadPolicyProvider key={`${project.id}|${identity}`} projectId={project.id} username={session.username} globalRole={session.role} projectRole={project.currentRole}>
      <DownloadPolicyPanel project={project} session={session} notify={notify} registerLeaveGuard={registerLeaveGuard} />
    </DownloadPolicyProvider>}
    {editor && admin && <PersonnelEditor value={editor} projects={[]} session={session} onClose={() => setEditor(null)} onSaved={() => saved(editor === 'new' ? '用户及项目授权已创建' : '用户资料已保存')} />}
    {grants && manage && (admin ? <AccountProjectGrants person={grants} onClose={() => setGrants(null)} onSaved={() => saved('项目授权已保存')} /> :
      <ProjectGrantsEditor person={grants} projects={project ? [project] : []} scope={project?.id} onClose={() => setGrants(null)} onSaved={() => saved('项目授权已保存')} />)}
    {adding && project && manage && <ExistingMemberDialog project={project} onClose={() => setAdding(false)} onSaved={() => saved('已有账号已加入项目')} />}
    {reset && admin && <PasswordReset value={reset} onClose={() => setReset(null)} onSaved={() => saved('密码已重置，旧会话已失效')} />}
    {confirm && admin && <Confirm {...confirm} onConfirm={confirm.run} onClose={() => setConfirm(null)} />}
  </section>;
}
