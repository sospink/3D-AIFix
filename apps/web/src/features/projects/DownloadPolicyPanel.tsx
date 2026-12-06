import { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { DOWNLOAD_CATEGORIES, DOWNLOAD_LABELS, DOWNLOAD_ROLES, allDownloadRules, cloneDownloadRules, readDownloadPolicyDraft, sameDownloadRules, type DownloadPolicy, type DownloadPolicyDraft } from '../../domain/downloadPolicy';
import type { Project, Session } from '../production/types';
import { apiMessage, liveApi } from '../production/api';
import { Confirm, ErrorState, label, Notice, Pending } from '../production/ui';
import { notifyDownloadPolicyChanged, useDownloadAccess } from './DownloadPolicyProvider';

export function DownloadPolicyPanel({ project, session, notify, registerLeaveGuard }: {
  project: Project; session: Session; notify: (message: string) => void;
  registerLeaveGuard?: (guard: () => boolean) => () => void;
}) {
  const access = useDownloadAccess();
  const storageKey = `reform:download-policy-draft:${encodeURIComponent(session.username)}:${project.id}`;
  const [draft, setDraft] = useState<DownloadPolicyDraft | null>(() => {
    try { return readDownloadPolicyDraft(sessionStorage.getItem(storageKey)); } catch { return null; }
  });
  const [busy, setBusy] = useState(false), [reading, setReading] = useState(false), [error, setError] = useState('');
  const [latest, setLatest] = useState<DownloadPolicy | null>(null);
  const [confirm, setConfirm] = useState<'SAVE' | 'ALLOW_ALL' | 'DISCARD' | 'REBASE' | null>(null);
  const dirty = !!draft && !sameDownloadRules(draft.rules, draft.baseRules);
  const dirtyRef = useRef(dirty); dirtyRef.current = dirty;
  const canManage = !!access.policy?.canManage && (session.role === 'ADMIN' || project.currentRole === 'OWNER');
  const writable = canManage && access.ready;
  const current = access.policy;
  const conflict = current && draft && current.revision !== draft.baseRevision ? current : latest;
  useEffect(() => {
    if (!current || draft) return;
    setDraft({ baseRevision: current.revision, rules: cloneDownloadRules(current.rules), baseRules: cloneDownloadRules(current.rules) });
  }, [current?.revision, current?.projectId]);
  useEffect(() => registerLeaveGuard?.(() => !dirtyRef.current || window.confirm('文件访问策略尚未保存。草稿保留在当前标签页，是否离开？')), [registerLeaveGuard]);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);
  useEffect(() => {
    try { if (dirty && draft) sessionStorage.setItem(storageKey, JSON.stringify(draft)); else sessionStorage.removeItem(storageKey); }
    catch { /* The open matrix still retains edits if session storage is unavailable. */ }
  }, [draft, dirty, storageKey]);
  const readLatest = async () => {
    if (reading || busy) return;
    setReading(true);
    try { setLatest(await liveApi.downloadPolicy(project.id)); notifyDownloadPolicyChanged(project.id); setError('已读取服务器最新版本，本地勾选与原修订号保持不变。请对比后明确采用最新修订号或放弃草稿。'); }
    catch (cause) { setError(apiMessage(cause)); }
    finally { setReading(false); }
  };
  const save = async () => {
    if (!draft || !writable || busy) throw new Error('当前没有保存文件访问策略的权限。');
    setBusy(true); setError('');
    try {
      const value = await liveApi.updateDownloadPolicy(project.id, draft.baseRevision, draft.rules);
      setDraft({ baseRevision: value.revision, rules: cloneDownloadRules(value.rules), baseRules: cloneDownloadRules(value.rules) });
      setLatest(null); notifyDownloadPolicyChanged(project.id); notify('文件访问策略已保存，当前权限与预览将重新核对');
    } catch (cause) { setError(apiMessage(cause)); throw cause; }
    finally { setBusy(false); }
  };
  const rules = canManage ? draft?.rules ?? current?.rules : current?.rules ?? draft?.rules;
  const changes = draft ? DOWNLOAD_ROLES.flatMap(role => DOWNLOAD_CATEGORIES.filter(category => draft.rules[role][category] !== draft.baseRules[role][category]).map(category => ({ role, category }))) : [];
  const selfDenied = current && draft ? DOWNLOAD_CATEGORIES.filter(category => !draft.rules[current.currentRole][category]) : [];
  return <section className="live-section mt-8" aria-labelledby="download-policy-title">
    <header className="live-section-header"><div><h2 id="download-policy-title" className="inline-flex items-center gap-2"><ShieldCheck size={16} />文件访问策略</h2><p className="live-muted">按项目角色管理文件字节访问；项目已归档时，所有者与管理员仍可维护此安全设置。</p></div></header>
    <p className="live-muted mb-4">禁止读取某类文件时，该类三维或图片预览也会停用。能够预览的文件已经送达浏览器，不能据此保证“防复制”，也无法收回已下载的内容。</p>
    {access.error ? <ErrorState error={access.error} retry={() => void access.reload()} /> : !access.ready ? <Pending label="正在读取文件访问策略" /> : <>
      <div className="flex flex-wrap gap-2 mb-4 text-[12px]" aria-label="当前账号实际文件权限"><span className="text-text-muted">当前账号 · {label(current!.currentRole)}：</span>{DOWNLOAD_CATEGORIES.map(category => <span key={category} className={`live-tag ${access.allowed(category) ? '' : 'text-warning'}`}>{DOWNLOAD_LABELS[category]} · {access.allowed(category) ? '允许' : '受限'}</span>)}</div>
      {!canManage && <Notice tone="info">你可以查看规则和当前实际权限；只有项目所有者或团队管理员可以修改。{dirty ? '原编辑已保留，当前显示服务器规则，不能提交草稿。' : ''}</Notice>}
    </>}
    {rules && <div className="live-table-wrap mt-4 overflow-x-auto" role="region" aria-label="角色与文件类型访问矩阵" tabIndex={0}>
      <table className="live-table min-w-[660px]"><caption className="sr-only">文件访问策略：勾选代表允许读取，改动保存后才生效</caption><thead><tr><th scope="col">项目角色</th>{DOWNLOAD_CATEGORIES.map(category => <th key={category} scope="col">{DOWNLOAD_LABELS[category]}</th>)}</tr></thead>
        <tbody>{DOWNLOAD_ROLES.map(role => <tr key={role}><th scope="row" className="text-left font-normal">{label(role)}</th>{DOWNLOAD_CATEGORIES.map(category => <td key={category}><label className="inline-flex items-center gap-2"><input type="checkbox" checked={rules[role][category]} disabled={!writable || busy || reading}
          aria-label={`${label(role)} · ${DOWNLOAD_LABELS[category]}访问`} onChange={event => {
            if (!draft) return;
            const next = cloneDownloadRules(draft.rules); next[role][category] = event.target.checked;
            setDraft({ ...draft, rules: next }); setError('');
          }} /><span className="text-[12px] text-text-secondary">{rules[role][category] ? '允许' : '受限'}</span></label></td>)}</tr>)}</tbody></table>
    </div>}
    <p className="live-muted mt-2">窄屏可横向滚动矩阵。原始模型为上传源文件；工作模型为规范化网格与预览；报告类型优先于所属版本。完整归档包还要求包内各类文件均可读取。</p>
    {draft && <p role="status" className="live-muted mt-3">基于 r{draft.baseRevision} · {dirty ? `${changes.length} 项未保存修改` : current && current.revision !== draft.baseRevision ? '服务器已有新版本，等待明确核对' : '与当前记录一致'}{current?.updatedAt ? ` · 最近保存 ${new Date(current.updatedAt).toLocaleString('zh-CN', { hour12: false })}` : ''}{current?.updatedBy ? ` · ${current.updatedBy}` : ''}</p>}
    {error && <div className="mt-3"><Notice>{error}</Notice></div>}
    {conflict && draft && conflict.revision !== draft.baseRevision && <div className="live-section mt-4"><p className="live-muted">服务器当前为 r{conflict.revision}；你的编辑仍基于 r{draft.baseRevision}，未覆盖服务器记录。</p>
      <details><summary className="live-text-button cursor-pointer">对比服务器最新规则</summary><ul className="mt-2 text-[12px] text-text-secondary">{DOWNLOAD_ROLES.map(role => <li key={role}>{label(role)}：{DOWNLOAD_CATEGORIES.filter(category => conflict.rules[role][category]).map(category => DOWNLOAD_LABELS[category]).join('、') || '全部受限'}</li>)}</ul></details>
      <button type="button" className="live-text-button mt-2" disabled={!writable || busy || reading} onClick={() => setConfirm('REBASE')}>采用最新修订号，保留我的勾选</button>
    </div>}
    <footer className="live-form-actions"><button type="button" className="live-btn secondary" disabled={busy || reading} onClick={() => void readLatest()}>{reading ? '正在读取…' : '读取最新，保留我的编辑'}</button>
      <button type="button" className="live-btn secondary" disabled={!writable || busy || reading || !draft} onClick={() => setConfirm('ALLOW_ALL')}>重置为全部允许</button>
      <button type="button" className="live-btn secondary" disabled={busy || reading || !current || !draft || !dirty && current.revision === draft.baseRevision} onClick={() => setConfirm('DISCARD')}>{dirty ? '放弃本地修改' : '使用服务器最新规则'}</button>
      <button type="button" className="live-btn" disabled={!writable || busy || reading || !dirty || !draft} onClick={() => setConfirm('SAVE')}>保存文件策略</button>
    </footer>
    {confirm && <Confirm title={confirm === 'SAVE' ? '确认保存文件访问策略' : confirm === 'ALLOW_ALL' ? '重置为全部允许' : confirm === 'REBASE' ? '以最新版本继续编辑' : '放弃未保存的文件策略'}
      description={confirm === 'SAVE' ? `将修改 ${changes.length} 项文件权限，保存后对当前项目成员生效。${selfDenied.length ? `当前账号也将限制读取：${selfDenied.map(category => DOWNLOAD_LABELS[category]).join('、')}；仍可在此维护策略。` : ''}已经送达浏览器的字节无法收回。` :
        confirm === 'ALLOW_ALL' ? '将4种项目角色的6类文件权限全部勾选为允许。这只更改本地草稿，仍需点击保存并确认才会生效。' :
          confirm === 'REBASE' ? '保留你的全部勾选，改用服务器最新修订号；再次保存时可能替代其他成员刚刚修改的规则。请先核对对比结果。' : '将丢弃本地未保存勾选，并使用已经读取的服务器当前规则。'}
      action={confirm === 'SAVE' ? '确认保存文件策略' : confirm === 'ALLOW_ALL' ? '确认全部允许（未保存）' : confirm === 'REBASE' ? '确认采用最新修订号' : '确认放弃本地修改'}
      disabled={busy || (confirm !== 'DISCARD' && !writable)} disabledReason="当前权限或连接状态不允许此操作。"
      onClose={() => setConfirm(null)} onConfirm={async () => {
        if (confirm === 'SAVE') await save();
        else if (confirm === 'ALLOW_ALL' && draft) { setDraft({ ...draft, rules: allDownloadRules(true) }); setError('已将草稿重置为全部允许，尚未保存。'); }
        else if (confirm === 'REBASE' && draft && conflict) { setDraft({ baseRevision: conflict.revision, rules: cloneDownloadRules(draft.rules), baseRules: cloneDownloadRules(conflict.rules) }); setLatest(null); setError('已采用最新修订号，勾选保持不变；请核对后重新保存。'); }
        else if (confirm === 'DISCARD' && current) { setDraft({ baseRevision: current.revision, rules: cloneDownloadRules(current.rules), baseRules: cloneDownloadRules(current.rules) }); setLatest(null); setError(''); }
      }} />}
  </section>;
}
