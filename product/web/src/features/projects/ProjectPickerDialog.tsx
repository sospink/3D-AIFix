import { useEffect, useState } from 'react';
import { ToolbarSearch } from '../../components/ToolbarSearch';
import { liveApi } from '../production/api';
import type { Project } from '../production/types';
import { Empty, ErrorState, Modal, Pagination, Pending, useRemote } from '../production/ui';
import { displayName } from '../../domain/displayName';

export function ProjectPickerDialog({ title, onSelect, onClose, excluded, allLabel }: {
  title: string; onSelect: (p: Project | null) => void; onClose: () => void; excluded?: Set<string>; allLabel?: string;
}) {
  const [input, setInput] = useState(''), [query, setQuery] = useState(''), [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => { setPage(1); setQuery(input.trim()); }, 250);
    return () => clearTimeout(timer);
  }, [input]);
  const result = useRemote(JSON.stringify([query, page]), () => liveApi.projectPage(query, 'ALL', page, 8));
  return <Modal title={title} onClose={onClose}>
    <ToolbarSearch aria-label="查找可见项目" placeholder="搜索项目名称或说明" maxLength={200} value={input} onChange={e => setInput(e.target.value)}/>
    {allLabel && <button type="button" className="live-text-button" onClick={() => onSelect(null)}>{allLabel}</button>}
    {result.error ? <ErrorState error={result.error} retry={result.reload}/> : !result.data ? <Pending/> : <>
      {!result.data.total && <Empty title="没有匹配项目" />}
      {result.data.items.map(p => <div key={p.id} className="personnel-grant-row">
        <span className="personnel-grant-name">{displayName(p.name)}{p.status === 'ARCHIVED' && ' · 已归档'}</span>
        <button type="button" className="live-text-button" disabled={excluded?.has(p.id)} aria-label={`选择${p.name}`} onClick={() => onSelect(p)}>{excluded?.has(p.id) ? '已选择' : '选择'}</button>
      </div>)}
      <Pagination page={page} size={8} total={result.data.total} change={setPage}/>
    </>}
  </Modal>;
}
