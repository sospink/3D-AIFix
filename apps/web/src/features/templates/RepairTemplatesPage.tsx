import { useEffect, useRef, useState } from 'react';
import { displayName } from '../../domain/displayName';
import { FileText, Plus, Search } from 'lucide-react';
import { StudioSelect } from '../../components/StudioSelect';
import { canEditProjectContent, PROJECT_ARCHIVED_REASON, projectArchived } from '../../domain/projectAccess';
import { liveApi, apiMessage } from '../production/api';
import type { Project, RepairTemplate, Session } from '../production/types';
import { Confirm, Empty, ErrorState, Modal, Notice, Pagination, Pending, dateLabel, useRemote } from '../production/ui';
import { TemplateEditor } from './TemplateEditor';

export function RepairTemplatesPage({ project, session, notify, registerLeaveGuard }: {
  project: Project; session: Session; notify: (message: string) => void; registerLeaveGuard?: (guard: () => boolean) => () => void;
}) {
  const [search, setSearch] = useState(''), [q, setQ] = useState(''), [enabled, setEnabled] = useState(''), [page, setPage] = useState(1);
  const [edit, setEdit] = useState<RepairTemplate | 'new' | null>(null), [detail, setDetail] = useState<RepairTemplate | null>(null), [remove, setRemove] = useState<RepairTemplate | null>(null), [toggle, setToggle] = useState<RepairTemplate | null>(null);
  const [dirty, setDirty] = useState(false); const dirtyRef = useRef(dirty); dirtyRef.current = dirty;
  useEffect(() => registerLeaveGuard?.(() => !dirtyRef.current || window.confirm('模板编辑尚未保存。草稿暂存在当前标签页，是否离开？')), [registerLeaveGuard]);
  useEffect(() => { if (!dirty) return; const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; }; window.addEventListener('beforeunload', beforeUnload); return () => window.removeEventListener('beforeunload', beforeUnload); }, [dirty]);
  useEffect(() => { if (search.trim() === q) return; const timer = window.setTimeout(() => { setQ(search.trim()); setPage(1); }, 250); return () => window.clearTimeout(timer); }, [search, q]);
  const templates = useRemote(`${project.id}|${q}|${enabled}|${page}`, () => liveApi.repairTemplates(project.id, q, enabled, page, 12));
  const writable = canEditProjectContent(project, session);
  useEffect(() => { if (templates.data && page > Math.max(1, Math.ceil(templates.data.total / 12))) setPage(Math.max(1, Math.ceil(templates.data.total / 12))); }, [templates.data?.total, page]);
  return <section className="live-page"><header className="live-page-heading"><div><span className="live-eyebrow"><FileText size={14} />{displayName(project.name)}</span><h1>方案模板</h1><p>复用文字目标与适用说明，每次修复仍需核对真实模型、边界和人工确认。</p></div><button className="live-btn" disabled={!writable} onClick={() => setEdit('new')}><Plus size={15} />新建模板</button></header>
    {projectArchived(project) ? <Notice tone="info">{PROJECT_ARCHIVED_REASON}</Notice> : !writable && <Notice tone="info">当前角色可查看模板及历史版本；操作员、所有者和管理员可以维护模板。</Notice>}
    <div className="live-toolbar"><label className="live-search"><Search size={15} /><input aria-label="搜索方案模板" placeholder="搜索名称或适用说明" value={search} onChange={event => setSearch(event.target.value)} /></label><StudioSelect aria-label="模板启用状态" value={enabled} onValueChange={value => { setEnabled(value); setPage(1); }} options={[{ value: '', label: '全部状态' }, { value: 'true', label: '已启用' }, { value: 'false', label: '已停用' }]} /><button className="live-btn secondary" onClick={templates.reload}>刷新</button></div>
    {templates.error ? <ErrorState error={templates.error} retry={templates.reload} /> : templates.loading && !templates.data ? <Pending label="正在读取项目模板" /> : templates.data?.items.length ? <div className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] divide-y divide-[#252A2F]">{templates.data.items.map(template => <article key={template.id} className="p-lg flex flex-wrap items-center justify-between gap-md hover:bg-[#22262A]/40 transition-colors"><div className="min-w-0 flex-1"><div className="flex items-center gap-sm flex-wrap"><h2 className="font-heading text-[15px] text-text-primary break-words">{template.name}</h2><span className="font-technical text-[11px] text-text-muted">r{template.revision}</span><span className="live-tag">{template.enabled ? '已启用' : '已停用'}</span></div><p className="text-[12px] text-text-secondary mt-1 line-clamp-2">{template.description || '未填写适用说明'}</p><p className="text-[11px] text-text-muted mt-1">{template.updatedBy || template.createdBy || '—'} · {dateLabel(template.updatedAt || template.createdAt)}</p></div><div className="live-button-row"><button className="live-btn secondary" onClick={() => setDetail(template)}>详情与历史</button>{writable && <><button className="live-text-button" onClick={() => setEdit(template)}>编辑</button><button className="live-text-button" onClick={() => setToggle(template)}>{template.enabled ? '停用' : '启用'}</button><button className="live-text-button danger" onClick={() => setRemove(template)}>删除</button></>}</div></article>)}</div> : <Empty title={q || enabled ? '没有匹配的模板' : '尚无项目模板'}>可将工作台中经整理的文字目标保存为模板。模板不会替代资产分析与人工评审。</Empty>}
    <Pagination page={page} size={12} total={templates.data?.total ?? 0} change={setPage} />
    {edit && <TemplateEditor key={edit === 'new' ? 'new' : edit.id} project={project} session={session} template={edit === 'new' ? undefined : edit} onDirtyChange={setDirty} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); templates.reload(); notify('方案模板已保存为新版本'); }} />}
    {detail && <TemplateDetails project={project} templateId={detail.id} onClose={() => setDetail(null)} />}
    {toggle && <Confirm disabled={!writable} disabledReason="当前项目或角色只允许查看模板。" title={toggle.enabled ? '停用模板' : '启用模板'} description={`${toggle.name} · r${toggle.revision}。此操作形成新版本，不会改动历史方案快照。`} action={toggle.enabled ? '确认停用' : '确认启用'} onClose={() => setToggle(null)} onConfirm={async () => { if (!writable) throw new Error('项目或角色只读'); await liveApi.updateRepairTemplate(project.id, toggle.id, toggle.revision, { enabled: !toggle.enabled }); templates.reload(); notify('模板启用状态已更新'); }} />}
    {remove && <Confirm disabled={!writable} disabledReason="当前项目或角色只允许查看模板。" title="删除方案模板" description={`删除“${remove.name}”后不再出现在可选列表。已保存的模板版本和计划快照继续保留；删除不能撤销。`} action="确认删除" danger onClose={() => setRemove(null)} onConfirm={async () => { if (!writable) throw new Error('项目或角色只读'); await liveApi.deleteRepairTemplate(project.id, remove.id, remove.revision); templates.reload(); notify('模板已从当前列表移除'); }} />}
  </section>;
}
function TemplateDetails({ project, templateId, onClose }: { project: Project; templateId: string; onClose: () => void }) {
  const current = useRemote(`${project.id}|${templateId}`, () => liveApi.repairTemplate(project.id, templateId));
  const [page, setPage] = useState(1), [version, setVersion] = useState<RepairTemplate | null>(null);
  const history = useRemote(`${project.id}|${templateId}|${page}`, () => liveApi.repairTemplateRevisions(project.id, templateId, page, 10));
  const displayed = version ?? current.data;
  return <Modal title="模板详情与不可变历史版本" wide onClose={onClose}>{!!current.error && <Notice>{apiMessage(current.error)}。仍可按权限查看下面的历史版本。</Notice>}
    {displayed ? <TemplateText template={displayed} /> : current.loading ? <Pending /> : null}
    <section className="live-section"><div className="live-section-header"><h2>历史版本</h2><button type="button" className="live-text-button" onClick={() => setVersion(null)}>查看当前版本</button></div><p className="live-muted">历史仅供查看；应用时必须重新选择当前启用版本。</p>
      {history.error ? <ErrorState error={history.error} retry={history.reload} /> : history.loading && !history.data ? <Pending /> : history.data?.items.map(item => <button key={item.revision} type="button" onClick={() => setVersion(item)} className={`live-list-row w-full text-left ${displayed?.revision === item.revision ? 'text-primary' : ''}`}><span>r{item.revision} · {item.name}</span><span className="live-muted">{item.deleted ? '已删除' : item.enabled ? '启用' : '停用'} · {dateLabel(item.updatedAt)}</span></button>)}
      <Pagination page={page} size={10} total={history.data?.total ?? 0} change={setPage} />
    </section></Modal>;
}
export function TemplateText({ template }: { template: Pick<RepairTemplate, 'name' | 'revision' | 'description' | 'goal' | 'constraints'> }) {
  return <div className="flex flex-col gap-3"><div className="flex items-center gap-2"><h2 className="text-[15px] font-medium text-text-primary">{template.name}</h2><span className="font-technical text-[11px] text-text-muted">r{template.revision}</span></div><p className="text-[12px] text-text-muted whitespace-pre-wrap">{template.description || '未填写适用说明'}</p><div><span className="text-[11px] text-text-muted">文字目标</span><p className="text-[13px] text-text-secondary whitespace-pre-wrap break-words">{template.goal}</p></div>{template.constraints && <div><span className="text-[11px] text-text-muted">文字约束（非算法硬约束）</span><p className="text-[12px] text-text-secondary whitespace-pre-wrap break-words">{template.constraints}</p></div>}</div>;
}
