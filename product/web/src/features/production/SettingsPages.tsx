import { useEffect, useState } from 'react';
import { ArrowRight, Cable, CheckCircle2, FileText, KeyRound, Search, ShieldCheck, UserRound, X } from 'lucide-react';
import { displayName } from '../../domain/displayName';
import { liveApi, validateNewPassword } from './api';
import { usePlatformStatus } from '../platform/PlatformStatusProvider';
import type { Project, Session } from './types';
import { bytesLabel, dateLabel, Empty, ErrorState, FormSubmit, Modal, Notice, Pagination, Pending, useRemote, useSubmit } from './ui';

export function AccountPage({ session, onPasswordChanged }: { session: Session; onPasswordChanged: () => void }) {
  const [currentPassword, setCurrentPassword] = useState(''), [newPassword, setNewPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const submit = useSubmit();
  return <section className="live-page"><header className="live-page-heading"><div><span className="live-eyebrow"><UserRound size={14} />个人设置</span><h1>账号与安全</h1><p>账号权限以团队角色和项目授权为准。</p></div></header>
    <section className="live-settings-section"><h2>个人资料</h2><dl className="live-definition"><dt>显示姓名</dt><dd>{session.displayName || session.username}</dd><dt>登录用户名</dt><dd>{session.username}</dd><dt>团队角色</dt><dd>{session.role === 'ADMIN' ? '团队管理员' : '团队成员'}</dd></dl><p className="live-muted">姓名与团队角色由管理员维护；项目权限在项目成员中单独配置。</p></section>
    <section className="live-settings-section"><h2><KeyRound size={16} style={{ display: 'inline', marginRight: 8 }} />修改密码</h2><form style={{ maxWidth: 420 }} onSubmit={event => submit.run(event, async () => {
      if (newPassword !== confirmation) throw new Error('两次输入的新密码不一致。');
      validateNewPassword(newPassword);
      await liveApi.password(currentPassword, newPassword); setCurrentPassword(''); setNewPassword(''); setConfirmation(''); onPasswordChanged();
    })}><label className="live-field">当前密码<input type="password" autoComplete="current-password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} required maxLength={128} disabled={submit.busy} /></label>
      <label className="live-field">新密码<input type="password" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} required minLength={6} maxLength={72} disabled={submit.busy} /><small>至少6位，可使用纯数字，UTF-8不超过72字节。保存后需要重新登录。</small></label>
      <label className="live-field">再次输入新密码<input type="password" autoComplete="new-password" value={confirmation} onChange={e => setConfirmation(e.target.value)} required minLength={6} maxLength={72} disabled={submit.busy} /></label>
      {submit.error && <Notice>{submit.error}</Notice>}<FormSubmit busy={submit.busy}>更新密码并重新登录</FormSubmit></form></section>
  </section>;
}
const auditLabels: Record<string, string> = {
  AGENT_CONSOLE_OPENED: '打开 Agent 只读运行台',
  USER_CREATED: '创建用户', USER_UPDATED: '更新用户权限或资料', USER_DELETED: '删除用户', USER_PASSWORD_RESET: '重置用户密码', PASSWORD_CHANGED: '修改密码',
  PROJECT_CREATED: '创建项目', PROJECT_UPDATED: '更新项目', PROJECT_DELETED: '删除项目', PROJECT_MEMBER_CHANGED: '更新项目成员', PROJECT_MEMBER_REMOVED: '移除项目成员',
  ASSET_UPLOADED: '导入模型', ASSET_VERSION_UPLOADED: '上传新版本', ASSET_RENAMED: '更新资产名称', ASSET_DELETED: '移除资产',
  PLAN_REQUESTED: '提交 AI 规划', PLAN_DRAFT_CREATED: '方案草案已生成', PLAN_APPROVED_AND_SUBMITTED: '确认方案并提交修复',
  TASK_CREATED: '创建任务', TASK_CLAIMED: '执行端领取任务', TASK_COMPLETED: '任务结果已保存', TASK_FAILED: '任务失败', TASK_CANCEL_REQUESTED: '请求取消任务',
  CANDIDATE_ADOPT: '采用候选并归档', CANDIDATE_REJECT: '驳回候选',
};
export function AuditPage({ project, initialSearch = '' }: { project?: Project; initialSearch?: string }) {
  const [query, setQuery] = useState(initialSearch), [search, setSearch] = useState(initialSearch), [page, setPage] = useState(1);
  useEffect(() => { const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(1); }, 250); return () => window.clearTimeout(timer); }, [query]);
  const audit = useRemote(`${project?.id ?? 'platform'}|${search}|${page}`, () => liveApi.audit(project?.id ?? '', search, page, 30));
  const lastPage = audit.data ? Math.max(1, Math.ceil(audit.data.total / 30)) : undefined;
  useEffect(() => { if (lastPage !== undefined && page > lastPage) setPage(lastPage); }, [lastPage, page]);
  return <section className="live-page"><header className="live-page-heading"><div><span className="live-eyebrow"><ShieldCheck size={14} />{project ? displayName(project.name) : '平台管理'}</span><h1>审计记录</h1><p>追溯导入、权限变更、方案执行与人员决定，不展示敏感运行日志。</p></div></header><div className="live-toolbar"><label className="live-search"><Search size={16} /><input aria-label="搜索审计记录" placeholder="搜索操作人、动作或对象ID" value={query} onChange={e => setQuery(e.target.value)} /></label></div>
    {audit.error ? <ErrorState error={audit.error} retry={audit.reload} /> : !audit.data ? <Pending /> : !audit.data.items.length ? <Empty title="没有符合条件的审计记录">项目业务操作保存后，会在这里展示关联对象与操作时间。</Empty> :
      <><div className="live-table-wrap"><table className="live-table"><thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>关联对象</th></tr></thead><tbody>{audit.data.items.map(event => <tr key={event.id}><td>{dateLabel(event.createdAt)}</td><td>{event.actor}</td><td>{auditLabels[event.actionName] ?? event.actionName}</td><td className="font-technical" style={{ fontSize: 12 }}>{event.resourceId}</td></tr>)}</tbody></table></div><Pagination page={page} size={30} total={audit.data.total} change={setPage} /></>}
  </section>;
}
export function LiveConnection() {
  const { data, error, preset } = usePlatformStatus();
  const [open, setOpen] = useState(false);
  const names: [string, string | undefined][] = [['业务服务', data?.api], ['MySQL 数据库', data?.database], ['对象存储', data?.storage], ['几何 Worker', data?.worker], ['方案 Agent', data?.harness]];
  const allReady = !error && names.every(([, state]) => state === 'UP');
  return <>
    <button className="platform-connection-trigger" aria-label="查看平台连接状态"
      title={preset ? '预置演示 · 查看平台连接状态' : allReady ? '服务已连接' : '查看服务连接情况'} onClick={() => setOpen(true)}>
      <span aria-hidden="true" className={`platform-connection-dot${allReady ? ' is-ready' : ''}`} />
    </button>
    {open && <Modal title="平台连接状态" onClose={() => setOpen(false)}>
      {!!error && <Notice>无法读取服务状态，请检查 Java 服务与网络连接。</Notice>}
      {preset && <Notice tone="info">预置演示 · 方案、参考图和展示制作使用本地预置，不调用外部 AI 或 TokenHub。</Notice>}
      {names.map(([name, state]) => <div className="live-resource-line" key={name}><span>{name}</span><span className={state === 'UP' ? 'live-check-pass' : 'live-muted'}>{state === 'UP' ? '已连接' : state === 'NOT_CONFIGURED' ? '未配置' : state === 'DOWN' ? '连接失败' : '未连接'}</span></div>)}
      <p className="live-muted" style={{ marginTop: 18 }}>连接状态独立于单次任务结果。文件分析、方案和修复状态以对应资产记录为准。</p>
    </Modal>}
  </>;
}
