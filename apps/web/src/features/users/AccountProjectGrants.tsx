import { useEffect, useState } from 'react';
import { StudioSelect } from '../../components/StudioSelect';
import { ErrorState, FormSubmit, Modal, Notice, Pagination, Pending, useRemote, useSubmit } from '../production/ui';
import { MEMBER_ROLE_OPTIONS } from './ProjectGrantFields';
import { personnelApi, type GrantOption, type Person } from './personnelApi';

export function AccountProjectGrants({ person, onClose, onSaved }: { person: Person; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(''), [q, setQ] = useState(''), [page, setPage] = useState(1);
  const [assigned, setAssigned] = useState(false);
  const [changes, setChanges] = useState(new Map<string, { base: GrantOption['role']; next: GrantOption['role'] }>());
  const submit = useSubmit();
  useEffect(() => {
    const timer = setTimeout(() => { setQ(text.trim()); setPage(1); }, 250);
    return () => clearTimeout(timer);
  }, [text]);
  const rows = useRemote(JSON.stringify([person.username, q, assigned, page]), () => personnelApi.options(person.username, q, assigned, page));
  function change(row: GrantOption, next: GrantOption['role']) {
    setChanges(previous => {
      const updated = new Map(previous), base = previous.get(row.projectId)?.base ?? row.role;
      if (base === next) updated.delete(row.projectId);
      else updated.set(row.projectId, { base, next });
      return updated;
    });
  }
  return <Modal title={`项目授权 · ${person.displayName || person.username}`} wide onClose={() => { if (!submit.busy) onClose(); }}>
    <form onSubmit={event => submit.run(event, async () => {
      await personnelApi.changeGrants(person.username, [...changes].map(([projectId, { base, next }]) => ({
        projectId, base: base ? [{ projectId, role: base }] : [], assignments: next ? [{ projectId, role: next }] : [],
      })));
      onSaved();
    })}>
      {person.role === 'ADMIN' && <Notice tone="info">该账号具有平台管理员权限。</Notice>}
      <label className="live-field">搜索项目<input value={text} maxLength={200} onChange={e => setText(e.target.value)} /></label>
      <label className="live-checkbox"><input type="checkbox" checked={assigned} onChange={e => { setAssigned(e.target.checked); setPage(1); }}/>仅显示已授权项目</label>
      {rows.error ? <ErrorState error={rows.error} retry={rows.reload}/> : !rows.data ? <Pending /> : <>
        {!rows.data.total && <p className="live-muted">没有匹配项目</p>}
        {rows.data.items.map(row => <div key={row.projectId} className="personnel-grant-row">
          <div className="personnel-grant-name">{row.projectName}</div>
          {row.role === 'OWNER' ? <span className="live-tag">项目所有者 · 受保护</span> :
            <StudioSelect aria-label={`${row.projectName}的角色`} disabled={submit.busy}
              value={(changes.has(row.projectId) ? changes.get(row.projectId)?.next : row.role) ?? 'NONE'}
              options={[{value:'NONE',label:'无授权'}, ...MEMBER_ROLE_OPTIONS]}
              onValueChange={value => change(row, value === 'NONE' ? null : value as GrantOption['role'])}/>}
        </div>)}
        <Pagination page={page} size={8} total={rows.data.total} change={setPage}/>
      </>}
      {submit.error && <Notice>{submit.error}</Notice>}
      <footer className="live-form-actions"><button type="button" className="live-btn secondary" disabled={submit.busy} onClick={onClose}>取消</button>
        <FormSubmit busy={submit.busy} disabled={!changes.size}>保存项目授权{changes.size ? `（${changes.size}）` : ''}</FormSubmit></footer>
    </form>
  </Modal>;
}
