import { useState } from 'react';
import { displayName } from '../../domain/displayName';
import { StudioSelect } from '../../components/StudioSelect';
import { liveApi, validateNewPassword } from '../production/api';
import type { Project, Session, UserRecord } from '../production/types';
import { FormSubmit, Modal, Notice, useSubmit } from '../production/ui';
import { MEMBER_ROLE_OPTIONS, ProjectGrantFields } from './ProjectGrantFields';
import { personnelApi, type Person, type ProjectGrant } from './personnelApi';

export function PersonnelEditor({ value, projects, session, onClose, onSaved }: {
  value: Person | 'new'; projects: Project[]; session: Session; onClose: () => void; onSaved: () => void;
}) {
  const isNew = value === 'new';
  const [username, setUsername] = useState(isNew ? '' : value.username);
  const [displayName, setDisplayName] = useState(isNew ? '' : value.displayName);
  const [role, setRole] = useState<'ADMIN' | 'MEMBER'>(isNew ? 'MEMBER' : value.role || 'MEMBER');
  const [defaultRole, setDefaultRole] = useState<'ADMIN' | 'EDITOR' | 'REVIEWER' | 'VIEWER'>('EDITOR');
  const [password, setPassword] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [grants, setGrants] = useState<ProjectGrant[]>([]);
  const submit = useSubmit();
  const platformRole = isNew ? defaultRole === 'ADMIN' ? 'ADMIN' : 'MEMBER' : role;
  return <Modal title={isNew ? '创建用户并分配权限' : '编辑用户资料'} wide={isNew} onClose={() => { if (!submit.busy) onClose(); }}>
    <form onSubmit={event => submit.run(event, async () => {
      if (isNew) {
        validateNewPassword(password);
        await personnelApi.create({ username: username.trim(), displayName: displayName.trim(), password, role: platformRole, enabled, assignments: grants });
      } else await liveApi.updateUser(value.username, { displayName: displayName.trim(), role });
      setPassword(''); onSaved();
    })}>
      <label className="live-field">账号<input required pattern="[A-Za-z0-9_.-]{3,64}" minLength={3} maxLength={64} value={username} onChange={e => setUsername(e.target.value)} disabled={!isNew || submit.busy} autoComplete="off" /><small>3–64位英文字母、数字、点、下划线或短横线。</small></label>
      <label className="live-field">姓名<input required maxLength={80} value={displayName} onChange={e => setDisplayName(e.target.value)} disabled={submit.busy} /></label>
      {isNew ? <label className="live-field">角色<StudioSelect aria-label="新用户角色" value={defaultRole} disabled={submit.busy}
        options={[{ value: 'ADMIN', label: '管理员 · 管理平台及所有项目' }, ...MEMBER_ROLE_OPTIONS]}
        onValueChange={next => {
          const selected = next as typeof defaultRole;
          setDefaultRole(selected);
          if (selected !== 'ADMIN') setGrants(current => current.map(grant => ({ ...grant, role: selected })));
        }} /><small>所选项目默认使用此角色，也可以逐个项目单独调整。</small></label>
        : <label className="live-field">平台权限<StudioSelect aria-label="平台权限" value={role} disabled={submit.busy || username.toLowerCase() === session.username.toLowerCase()}
        options={[{ value: 'MEMBER', label: '项目成员 · 按下方项目角色授权' }, { value: 'ADMIN', label: '管理员 · 管理平台及所有项目' }]}
        onValueChange={next => setRole(next as UserRecord['role'])} /></label>}
      {platformRole === 'ADMIN' && <Notice tone="info">管理员拥有所有项目的管理权限，项目授权不限制其平台权限；模型文件仍受项目文件策略约束。</Notice>}
      {isNew && <>
        <ProjectGrantFields projects={projects} value={grants} onChange={setGrants} disabled={submit.busy} pagedPicker defaultRole={defaultRole === 'ADMIN' ? 'EDITOR' : defaultRole} />
        <label className="live-field">初始密码<input type="password" required minLength={6} maxLength={72} autoComplete="new-password" value={password} disabled={submit.busy} onChange={e => setPassword(e.target.value)} /><small>至少6位，可使用纯数字，UTF-8不超过72字节。</small></label>
        <label className="live-field">账号状态<StudioSelect aria-label="账号状态" value={enabled ? 'true' : 'false'} onValueChange={value => setEnabled(value === 'true')} disabled={submit.busy} options={[{ value: 'true', label: '启用' }, { value: 'false', label: '停用' }]} /></label>
      </>}
      {submit.error && <Notice>{submit.error}</Notice>}
      <footer className="live-form-actions"><button className="live-btn secondary" type="button" disabled={submit.busy} onClick={onClose}>取消</button><FormSubmit busy={submit.busy}>{isNew ? '创建并分配' : '保存修改'}</FormSubmit></footer>
    </form>
  </Modal>;
}

export function ProjectGrantsEditor({ person, projects, scope, onClose, onSaved }: {
  person: Person; projects: Project[]; scope?: string; onClose: () => void; onSaved: () => void;
}) {
  const base = person.assignments.filter(item => !scope || item.projectId === scope).map(({ projectId, role }) => ({ projectId, role }));
  const [grants, setGrants] = useState<ProjectGrant[]>(base);
  const submit = useSubmit();
  return <Modal title={`项目授权 · ${person.displayName || person.username}`} wide onClose={() => { if (!submit.busy) onClose(); }}>
    <form onSubmit={event => submit.run(event, async () => { await personnelApi.grants(person.username, base, grants, scope); onSaved(); })}>
      {person.role === 'ADMIN' && <Notice tone="info">该账号是平台管理员。移除项目成员关系不会撤销管理员的全局访问权限。</Notice>}
      {!person.enabled && <Notice tone="info">账号已停用，可以移除授权；添加或修改角色前请由管理员启用账号。</Notice>}
      <ProjectGrantFields projects={projects} value={grants} onChange={setGrants} disabled={submit.busy} />
      {submit.error && <Notice>{submit.error} 发生冲突时请关闭并刷新列表，当前草稿不会覆盖其他人的修改。</Notice>}
      <footer className="live-form-actions"><button type="button" className="live-btn secondary" disabled={submit.busy} onClick={onClose}>取消</button><FormSubmit busy={submit.busy}>保存项目授权</FormSubmit></footer>
    </form>
  </Modal>;
}

export function ExistingMemberDialog({ project, onClose, onSaved }: { project: Project; onClose: () => void; onSaved: () => void }) {
  const [username, setUsername] = useState('');
  const [role, setRole] = useState('EDITOR');
  const submit = useSubmit();
  return <Modal title="添加已有账号到项目" onClose={() => { if (!submit.busy) onClose(); }}><form onSubmit={event => submit.run(event, async () => {
    await personnelApi.grants(username.trim(), [], [{ projectId: project.id, role: role as ProjectGrant['role'] }], project.id); onSaved();
  })}>
    <p className="live-muted">{displayName(project.name)} · 仅添加已有且启用的账号，不创建平台用户。</p>
    <label className="live-field">账号<input value={username} onChange={e => setUsername(e.target.value)} required maxLength={64} disabled={submit.busy} /></label>
    <label className="live-field">项目角色<StudioSelect aria-label="新增成员角色" value={role} onValueChange={setRole} options={MEMBER_ROLE_OPTIONS} disabled={submit.busy} /></label>
    {submit.error && <Notice>{submit.error}</Notice>}
    <footer className="live-form-actions"><button type="button" className="live-btn secondary" disabled={submit.busy} onClick={onClose}>取消</button><FormSubmit busy={submit.busy}>添加到项目</FormSubmit></footer>
  </form></Modal>;
}

export function PasswordReset({ value, onClose, onSaved }: { value: Person; onClose: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const submit = useSubmit();
  return <Modal title={`重置 ${value.displayName || value.username} 的密码`} onClose={() => { if (!submit.busy) onClose(); }}><form onSubmit={event => submit.run(event, async () => {
    if (password !== confirmation) throw new Error('两次输入的密码不一致。');
    validateNewPassword(password); await liveApi.resetPassword(value.username, password); setPassword(''); setConfirmation(''); onSaved();
  })}>
    <Notice tone="info">新密码保存后，已有登录会话失效。请通过团队认可的安全渠道告知用户。</Notice>
    <label className="live-field">新密码<input type="password" required minLength={6} maxLength={72} value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" disabled={submit.busy} /><small>至少6位，可使用纯数字。</small></label>
    <label className="live-field">确认密码<input type="password" required minLength={6} maxLength={72} value={confirmation} onChange={e => setConfirmation(e.target.value)} autoComplete="new-password" disabled={submit.busy} /></label>
    {submit.error && <Notice>{submit.error}</Notice>}
    <footer className="live-form-actions"><button type="button" className="live-btn secondary" onClick={onClose} disabled={submit.busy}>取消</button><FormSubmit busy={submit.busy}>确认重置</FormSubmit></footer>
  </form></Modal>;
}
