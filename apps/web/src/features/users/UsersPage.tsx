import { useEffect, useState } from 'react';
import { Plus, Search, ShieldCheck, UserRound } from 'lucide-react';
import { StudioSelect } from '../../components/StudioSelect';
import { liveApi, validateNewPassword } from '../production/api';
import type { Session, UserRecord } from '../production/types';
import { Confirm, Empty, ErrorState, FormSubmit, label, Modal, Notice, Pagination, Pending, useRemote, useSubmit } from '../production/ui';

export function UsersPage({ session, notify }: { session: Session; notify: (message: string) => void }) {
  const [q, setQ] = useState(''), [search, setSearch] = useState(''), [role, setRole] = useState(''), [enabled, setEnabled] = useState(''), [page, setPage] = useState(1);
  const [editor, setEditor] = useState<UserRecord | 'new' | null>(null), [reset, setReset] = useState<UserRecord | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; description: string; action: string; danger: boolean; run: () => Promise<void> } | null>(null);
  useEffect(() => { const timer = window.setTimeout(() => { setSearch(q.trim()); setPage(1); }, 250); return () => window.clearTimeout(timer); }, [q]);
  const users = useRemote(`${search}|${role}|${enabled}|${page}`, () => liveApi.users(search, page, 20, role, enabled));
  if (session.role !== 'ADMIN') return <Empty title="仅团队管理员可管理账号">你仍可在账号设置中修改自己的密码。</Empty>;
  const reload = () => users.reload();
  const isCurrent = (username: string) => username.toLowerCase() === session.username.toLowerCase();
  return <section className="live-page">
    <header className="live-page-heading"><div><span className="live-eyebrow"><ShieldCheck size={14} />团队与访问</span><h1>用户管理</h1><p>团队角色控制管理权限，项目成员角色单独分配。</p></div><button className="live-btn" onClick={() => setEditor('new')}><Plus size={16} />创建用户</button></header>
    <div className="live-toolbar"><label className="live-search"><Search size={16} /><input aria-label="搜索用户名或姓名" placeholder="搜索用户名或姓名" value={q} onChange={e => setQ(e.target.value)} /></label>
      <StudioSelect aria-label="按团队角色筛选" value={role} onValueChange={value => { setRole(value); setPage(1); }} options={[{ value: '', label: '全部角色' }, { value: 'ADMIN', label: '团队管理员' }, { value: 'MEMBER', label: '团队成员' }]} />
      <StudioSelect aria-label="按账号状态筛选" value={enabled} onValueChange={value => { setEnabled(value); setPage(1); }} options={[{ value: '', label: '全部状态' }, { value: 'true', label: '启用' }, { value: 'false', label: '停用' }]} />
    </div>
    {users.error ? <ErrorState error={users.error} retry={reload} /> : users.loading && !users.data ? <Pending /> : !users.data?.items.length ? <Empty title={search || role || enabled ? '没有符合筛选条件的用户' : '尚无用户记录'} action={<button className="live-btn secondary" onClick={() => { setQ(''); setRole(''); setEnabled(''); }}>清除筛选</button>} /> :
      <><div className="live-table-wrap"><table className="live-table"><thead><tr><th>用户</th><th>团队角色</th><th>状态</th><th>操作</th></tr></thead><tbody>{users.data.items.map(user => <tr key={user.username}>
        <td><span className="live-row-title"><UserRound size={14} style={{ display: 'inline', marginRight: 7 }} />{user.displayName || user.username}{isCurrent(user.username) && <span className="live-tag" style={{ marginLeft: 8 }}>我</span>}</span><span className="live-row-subtitle">{user.username}</span></td>
        <td>{label(user.role)}</td><td><span className={`live-status ${user.enabled ? 'success' : 'neutral'}`}><span className="live-status-dot" />{user.enabled ? '启用' : '停用'}</span></td>
        <td><div className="live-button-row"><button className="live-text-button" onClick={() => setEditor(user)}>编辑</button><button className="live-text-button" onClick={() => setReset(user)}>重置密码</button>
          <button className="live-text-button" disabled={isCurrent(user.username)} title={isCurrent(user.username) ? '不能停用当前登录账号' : undefined} onClick={() => setConfirm({ title: user.enabled ? '停用账号' : '启用账号', description: user.enabled ? `停用 ${user.displayName || user.username} 后，其已有会话将失效。` : `重新允许 ${user.displayName || user.username} 登录平台。`, action: user.enabled ? '确认停用' : '确认启用', danger: user.enabled, run: async () => { await liveApi.updateUser(user.username, { enabled: !user.enabled }); reload(); notify('账号状态已更新'); } })}>{user.enabled ? '停用' : '启用'}</button>
          <button className="live-text-button danger" disabled={isCurrent(user.username)} title={isCurrent(user.username) ? '不能删除当前登录账号' : undefined} onClick={() => setConfirm({ title: '删除用户', description: `删除账号 ${user.username}。有关联项目或业务记录时，服务端会阻止删除；可改为停用。`, action: '确认删除', danger: true, run: async () => { await liveApi.deleteUser(user.username); reload(); notify('用户已删除'); } })}>删除</button>
        </div></td></tr>)}</tbody></table></div><Pagination page={page} size={20} total={users.data.total} change={setPage} /></>}
    {editor && <UserEditor value={editor} currentUsername={session.username} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); reload(); notify(editor === 'new' ? '用户已创建' : '用户资料已更新'); }} />}
    {reset && <PasswordReset value={reset} onClose={() => setReset(null)} onSaved={() => { setReset(null); notify('密码已重置，该用户旧会话已失效'); }} />}
    {confirm && <Confirm title={confirm.title} description={confirm.description} action={confirm.action} danger={confirm.danger} onConfirm={confirm.run} onClose={() => setConfirm(null)} />}
  </section>;
}

function UserEditor({ value, currentUsername, onClose, onSaved }: { value: UserRecord | 'new'; currentUsername: string; onClose: () => void; onSaved: () => void }) {
  const isNew = value === 'new';
  const [username, setUsername] = useState(isNew ? '' : value.username), [displayName, setDisplayName] = useState(isNew ? '' : value.displayName), [role, setRole] = useState(isNew ? 'MEMBER' : value.role), [password, setPassword] = useState('');
  const submit = useSubmit();
  return <Modal title={isNew ? '创建团队用户' : '编辑用户资料'} onClose={() => { if (!submit.busy) onClose(); }}><form onSubmit={event => submit.run(event, async () => {
    if (isNew) { validateNewPassword(password); await liveApi.createUser({ username: username.trim(), displayName: displayName.trim(), password, role }); }
    else await liveApi.updateUser(value.username, { displayName: displayName.trim(), role: role as UserRecord['role'] });
    onSaved();
  })}><label className="live-field">用户名<input required pattern="[A-Za-z0-9_.-]{3,64}" minLength={3} maxLength={64} value={username} onChange={e => setUsername(e.target.value)} disabled={!isNew || submit.busy} autoComplete="off" /><small>3–64位英文字母、数字、点、下划线或短横线，创建后不可更改。</small></label>
    <label className="live-field">显示姓名<input required maxLength={80} value={displayName} onChange={e => setDisplayName(e.target.value)} disabled={submit.busy} /></label>
    <label className="live-field">团队角色<StudioSelect aria-label="团队角色" value={role} onValueChange={value => setRole(value as UserRecord['role'])} disabled={submit.busy || (!isNew && value.username.toLowerCase() === currentUsername.toLowerCase())} options={[{ value: 'MEMBER', label: '团队成员' }, { value: 'ADMIN', label: '团队管理员' }]} /><small>管理员可以管理团队账号。项目访问权限在项目成员中配置。</small></label>
    {isNew && <label className="live-field">初始密码<input type="password" required minLength={12} maxLength={72} value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" disabled={submit.busy} /><small>至少12位，UTF-8不超过72字节；创建后不会回显。</small></label>}
    {submit.error && <Notice>{submit.error}</Notice>}<footer className="live-form-actions"><button type="button" className="live-btn secondary" disabled={submit.busy} onClick={onClose}>取消</button><FormSubmit busy={submit.busy}>{isNew ? '创建用户' : '保存修改'}</FormSubmit></footer>
  </form></Modal>;
}
function PasswordReset({ value, onClose, onSaved }: { value: UserRecord; onClose: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState(''); const submit = useSubmit();
  return <Modal title={`重置 ${value.displayName || value.username} 的密码`} onClose={() => { if (!submit.busy) onClose(); }}><form onSubmit={event => submit.run(event, async () => {
    if (password !== confirmation) throw new Error('两次输入的密码不一致。'); validateNewPassword(password); await liveApi.resetPassword(value.username, password); setPassword(''); setConfirmation(''); onSaved();
  })}><Notice tone="info">新密码保存后，已有登录会话会失效。请通过团队认可的安全渠道告知用户。</Notice>
    <label className="live-field">新密码<input required type="password" minLength={12} maxLength={72} value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" /></label>
    <label className="live-field">再次输入新密码<input required type="password" minLength={12} maxLength={72} value={confirmation} onChange={e => setConfirmation(e.target.value)} autoComplete="new-password" /></label>
    {submit.error && <Notice>{submit.error}</Notice>}<footer className="live-form-actions"><button type="button" className="live-btn secondary" onClick={onClose} disabled={submit.busy}>取消</button><FormSubmit busy={submit.busy}>确认重置</FormSubmit></footer>
  </form></Modal>;
}
