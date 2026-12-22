import { useEffect, useState } from 'react';
import { canEditProjectContent } from '../../domain/projectAccess';
import { editableGoal, readTemplateDraft, validateTemplate } from '../../domain/repairTemplates';
import { liveApi, apiMessage } from '../production/api';
import { Confirm, FormSubmit, Modal, Notice } from '../production/ui';
import type { Project, RepairTemplate, RepairTemplateInput, Session } from '../production/types';

export function TemplateEditor({ project, session, template, initialGoal = '', draftScope = '', onClose, onSaved, onDirtyChange }: {
  project: Project; session: Session; template?: RepairTemplate; initialGoal?: string; draftScope?: string;
  onClose: () => void; onSaved: (value: RepairTemplate) => void; onDirtyChange?: (dirty: boolean) => void;
}) {
  const original: RepairTemplateInput = { name: template?.name ?? '', description: template?.description ?? '', goal: template?.goal ?? editableGoal(initialGoal), constraints: template?.constraints ?? '', enabled: template?.enabled ?? true };
  const key = `aifix-template-editor:${encodeURIComponent(session.username)}:${project.id}:${template?.id ?? 'new-' + draftScope}`;
  const [restored] = useState(() => { try { return readTemplateDraft(sessionStorage.getItem(key)); } catch { return null; } });
  const [input, setInput] = useState<RepairTemplateInput>(restored?.input ?? original), [revision, setRevision] = useState(restored?.baseRevision ?? template?.revision ?? 0);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [latest, setLatest] = useState<RepairTemplate | null>(null), [reading, setReading] = useState(false);
  const dirty = JSON.stringify(input) !== JSON.stringify(original), writable = canEditProjectContent(project, session);
  useEffect(() => { onDirtyChange?.(dirty); return () => onDirtyChange?.(false); }, [dirty, onDirtyChange]);
  useEffect(() => { try { if (dirty) sessionStorage.setItem(key, JSON.stringify({ input, baseRevision: revision })); else sessionStorage.removeItem(key); } catch { /* The open form remains intact. */ } }, [input, revision, key, dirty]);
  const [confirmClose, setConfirmClose] = useState(false);
  const close = () => {
    if (busy) return;
    if (dirty) setConfirmClose(true);
    else onClose();
  };
  const patch = (field: keyof RepairTemplateInput, value: string | boolean) => setInput(previous => ({ ...previous, [field]: value }));
  return <Modal title={template ? '编辑方案模板' : '新建方案模板'} onClose={close}><form onSubmit={async event => {
    event.preventDefault(); if (busy) return; setError('');
    try { if (!writable) throw new Error('当前项目或角色只允许查看模板。'); validateTemplate(input); setBusy(true);
      const body = { ...input, name: input.name.trim(), description: input.description.trim(), goal: input.goal.trim(), constraints: input.constraints.trim() };
      const value = template ? await liveApi.updateRepairTemplate(project.id, template.id, revision, body) : await liveApi.createRepairTemplate(project.id, body);
      try { sessionStorage.removeItem(key); } catch { /* Optional local draft cleanup. */ }
      onSaved(value);
    } catch (cause) { setError(apiMessage(cause)); } finally { setBusy(false); }
  }}>
    <p className="live-muted">模板只提供修复目标的文字起点；不会保存选区、文件参考、空间保护、人工批准或对称平面。</p>
    <label className="live-field">模板名称<input autoFocus required maxLength={80} value={input.name} disabled={busy || !writable} onChange={event => patch('name', event.target.value)} /></label>
    <label className="live-field">适用说明<textarea rows={2} maxLength={500} value={input.description} disabled={busy || !writable} onChange={event => patch('description', event.target.value)} /></label>
    <label className="live-field">修复目标<textarea required rows={4} maxLength={1600} value={input.goal} disabled={busy || !writable} onChange={event => patch('goal', event.target.value)} /></label>
    <label className="live-field">文字约束（非算法硬约束）<textarea rows={2} maxLength={300} value={input.constraints} disabled={busy || !writable} onChange={event => patch('constraints', event.target.value)} /></label>
    <label className="live-checkbox"><input type="checkbox" checked={input.enabled} disabled={busy || !writable} onChange={event => patch('enabled', event.target.checked)} /><span>启用模板，允许成员将其应用为目标起点</span></label>
    {restored && <p className="live-muted">已恢复本标签页的未保存内容，保存仍使用原版本校验。</p>}
    {error && <Notice>{error}</Notice>}
    {template && error && <button type="button" disabled={busy || reading} className="live-text-button" onClick={async () => { setReading(true); try { setLatest(await liveApi.repairTemplate(project.id, template.id)); } catch (cause) { setError(apiMessage(cause)); } finally { setReading(false); } }}>{reading ? '正在读取…' : '读取最新版本，保留我的编辑'}</button>}
    {latest && <div className="live-section"><p className="live-muted">服务器最新：{latest.name} · r{latest.revision} · {latest.enabled ? '启用' : '停用'}</p><details><summary className="text-[12px] text-text-secondary cursor-pointer">查看服务器目标与文字约束</summary><p className="whitespace-pre-wrap text-[12px] text-text-secondary">{latest.goal}{latest.constraints ? '\n\n' + latest.constraints : ''}</p></details><button type="button" disabled={busy || !writable} className="live-text-button" onClick={() => { setRevision(latest.revision); setLatest(null); setError('已采用最新版本号，编辑内容保持不变。请核对后重新保存。'); }}>以最新版本继续保存我的编辑</button></div>}
    <footer className="live-form-actions"><span className="live-muted">{template ? `基于 r${revision}` : '新模板'} · {dirty ? '未保存' : '未修改'}</span><button type="button" className="live-btn secondary" disabled={busy} onClick={close}>取消</button><FormSubmit busy={busy} disabled={!writable}>保存模板</FormSubmit></footer>
  </form>
    {confirmClose && <Confirm title="关闭模板编辑？" description="未保存的模板草稿会保留在当前标签页。"
      action="保留草稿并关闭" onClose={() => setConfirmClose(false)} onConfirm={async () => onClose()} />}
  </Modal>;
}
