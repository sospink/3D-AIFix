import { useEffect, useState } from 'react';
import { StudioSelect } from '../../components/StudioSelect';
import { applyTemplateGoal } from '../../domain/repairTemplates';
import { canEditProjectContent } from '../../domain/projectAccess';
import { liveApi } from '../production/api';
import type { Project, RepairTemplate, Session } from '../production/types';
import { ErrorState, Modal, Notice, Pagination, Pending, useRemote } from '../production/ui';
import { TemplateText } from './RepairTemplatesPage';
export function TemplatePicker({ project, session, currentGoal, onClose, onApply }: {
  project: Project; session: Session; currentGoal: string; onClose: () => void;
  onApply: (template: RepairTemplate, mode: 'replace' | 'merge') => void;
}) {
  const [search, setSearch] = useState(''), [q, setQ] = useState(''), [page, setPage] = useState(1), [id, setId] = useState('');
  const [mode, setMode] = useState<'replace' | 'merge'>('replace'), [error, setError] = useState('');
  useEffect(() => { if (search.trim() === q) return; const timer = window.setTimeout(() => { setQ(search.trim()); setPage(1); }, 250); return () => window.clearTimeout(timer); }, [search, q]);
  const list = useRemote(`${project.id}|${q}|${page}`, () => liveApi.repairTemplates(project.id, q, 'true', page, 8));
  const selected = useRemote<RepairTemplate | null>(`${project.id}|${id}`, () => id ? liveApi.repairTemplate(project.id, id) : Promise.resolve(null));
  let preview = '';
  try { if (selected.data) preview = applyTemplateGoal(currentGoal, selected.data, mode); } catch { /* Submission gives the actionable validation. */ }
  return <Modal title="应用方案模板" wide onClose={onClose}><p className="live-muted">只把模板目标和文字约束作为起点，不套用选区、空间保护、参考图片、人工批准或具体对称平面。</p>
    <label className="live-field">搜索启用模板<input className="kin-search-surface" aria-label="搜索可应用模板" value={search} onChange={event => { setSearch(event.target.value); setId(''); }} placeholder="模板名称或适用说明" /></label>
    {list.error ? <ErrorState error={list.error} retry={list.reload} /> : list.loading && !list.data ? <Pending /> : <>
      <label className="live-field">项目模板<StudioSelect aria-label="选择方案模板" value={id} onValueChange={value => { setId(value); setError(''); }} placeholder={list.data?.items.length ? '选择启用模板' : '暂无符合条件的启用模板'} options={(list.data?.items ?? []).map(item => ({ value: item.id, label: `${item.name} · r${item.revision}`, disabled: !item.enabled || item.deleted }))} /></label>
      <Pagination page={page} size={8} total={list.data?.total ?? 0} change={value => { setPage(value); setId(''); }} />
    </>}
    {selected.error ? <ErrorState error={selected.error} retry={selected.reload} /> : id && selected.loading ? <Pending label="核对模板当前版本" /> : selected.data && <section className="live-section"><TemplateText template={selected.data} />{(!selected.data.enabled || selected.data.deleted) && <Notice>此模板已停用或删除，不能用于新方案。请重新读取或选择其他模板。</Notice>}<button type="button" className="live-text-button" onClick={selected.reload}>重新核对当前版本</button></section>}
    <label className="live-field">目标写入方式<StudioSelect aria-label="模板目标写入方式" value={mode} onValueChange={value => setMode(value as 'replace' | 'merge')} options={[{ value: 'replace', label: '替换当前目标' }, { value: 'merge', label: '合并到当前目标后' }]} /></label>
    {preview && <details className="text-[12px] text-text-secondary"><summary className="cursor-pointer">预览确认后写入的目标（{preview.length}/2000字）</summary><p className="whitespace-pre-wrap break-words mt-2">{preview}</p></details>}
    {error && <Notice>{error}</Notice>}<footer className="live-form-actions"><button type="button" className="live-btn secondary" onClick={onClose}>取消</button><button type="button" className="live-btn" disabled={!canEditProjectContent(project, session) || !selected.data || !selected.data.enabled || selected.data.deleted || selected.loading || !!selected.error} onClick={() => {
      try { if (!selected.data) return; applyTemplateGoal(currentGoal, selected.data, mode); onApply(selected.data, mode); onClose(); } catch (cause) { setError(cause instanceof Error ? cause.message : '应用失败'); }
    }}>{mode === 'replace' ? '确认替换当前目标' : '确认合并文字目标'}</button></footer>
  </Modal>;
}
