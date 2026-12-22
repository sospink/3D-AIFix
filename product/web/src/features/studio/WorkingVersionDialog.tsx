import { useEffect, useRef, useState } from 'react';
import { randomUuid } from '../../shared/runtime/browserCrypto';
import { StudioSelect } from '../../components/StudioSelect';
import { rebaseWorkingVersionDraft, WORKING_OPERATION_LABELS, workingSourceEligible, workingVersionRequest } from '../../domain/workingVersions';
import { ApiClientError } from '../../shared/api/client';
import { apiMessage } from '../production/api';
import type { AssetRecord } from '../production/types';
import { FormSubmit, Modal, Notice } from '../production/ui';
import { workingVersionApi } from './workingVersionApi';
import { studioSnapshot, useStudioHistory } from './StudioHistory';
import { useRemote } from '../production/ui';
import type { AssetVersion } from '../production/types';
import type { WorkingVersionCreated, WorkingVersionDraft, WorkingVersionOperation } from './workingVersionTypes';

interface Props {
  asset: AssetRecord; username: string; initialOperation: WorkingVersionOperation;
  selectedVersionId?: string; writable: boolean; blockedReason?: string;
  onClose: () => void; onDirtyChange: (dirty: boolean) => void;
  onCreated: (value: WorkingVersionCreated) => void;
}
function initialDraft(asset: AssetRecord, operation: WorkingVersionOperation, selected?: string): WorkingVersionDraft {
  const versions = asset.versions ?? [];
  const source = versions.find(item => item.id === selected && workingSourceEligible(item, operation))
    ?? versions.find(item => item.id === asset.currentVersionId && workingSourceEligible(item, operation))
    ?? [...versions].reverse().find(item => workingSourceEligible(item, operation));
  return { operation, sourceVersionId: selected || source?.id || '', expectedCurrentVersionId: asset.currentVersionId,
    requestId: randomUuid(), keepLargestComponent: false, repairWinding: true,
    smoothingIterations: '0', smoothingLambda: '0.25', targetFaces: '',
    denoiseIterations: '0', maxDisplacementMm: '.2', featureAngleDegrees: '35',
    rotationX: '0', rotationY: '0', rotationZ: '0' };
}
function restoreDraft(key: string, fallback: WorkingVersionDraft): WorkingVersionDraft {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (!value || typeof value !== 'object') return fallback;
    const record = value as Record<string, unknown>;
    if (record.operation !== fallback.operation || typeof record.sourceVersionId !== 'string'
      || typeof record.expectedCurrentVersionId !== 'string' || typeof record.requestId !== 'string'
      || typeof record.keepLargestComponent !== 'boolean' || typeof record.repairWinding !== 'boolean'
      || !['smoothingIterations', 'smoothingLambda', 'targetFaces'].every(field => typeof record[field] === 'string')) return fallback;
    return { operation: fallback.operation, sourceVersionId: record.sourceVersionId,
      expectedCurrentVersionId: record.expectedCurrentVersionId, requestId: record.requestId,
      keepLargestComponent: record.keepLargestComponent, repairWinding: record.repairWinding,
      smoothingIterations: String(record.smoothingIterations), smoothingLambda: String(record.smoothingLambda),
      targetFaces: String(record.targetFaces),
      ...Object.fromEntries(['denoiseIterations', 'maxDisplacementMm', 'featureAngleDegrees',
        'rotationX', 'rotationY', 'rotationZ'].map(field => [field,
        typeof record[field] === 'string' ? record[field] : fallback[field as keyof WorkingVersionDraft]])) };
  } catch { return fallback; }
}
export function WorkingVersionDialog({ asset, username, initialOperation, selectedVersionId, writable, blockedReason, onClose, onDirtyChange, onCreated }: Props) {
  const key = `aifix-working:${encodeURIComponent(username)}:${asset.id}:${initialOperation}`;
  const [draft, setDraft] = useState(() => restoreDraft(key, initialDraft(asset, initialOperation, selectedVersionId)));
  const page = useStudioHistory<AssetVersion>(asset.id, 'files', asset.currentVersionId);
  const chosen = useRemote(`${asset.id}:${draft.sourceVersionId}`, () => studioSnapshot(asset.id, draft.sourceVersionId));
  const versions = chosen.data?.versions ?? asset.versions ?? [];
  const [busy, setBusy] = useState(false), [reading, setReading] = useState(false);
  const [error, setError] = useState(''), [conflict, setConflict] = useState(false), [confirmed, setConfirmed] = useState(false);
  const [info, setInfo] = useState('');
  const submitting = useRef(false);
  const active = useRef(true);
  const revision = useRef(0);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { onDirtyChange(true); return () => onDirtyChange(false); }, [onDirtyChange]);
  useEffect(() => { try { sessionStorage.setItem(key, JSON.stringify(draft)); } catch { /* Keep recoverable open form. */ } }, [key, draft]);
  const patch = (value: Partial<WorkingVersionDraft>) => {
    revision.current += 1; setDraft(previous => ({ ...previous, ...value, requestId: randomUuid() }));
    setConfirmed(false); setError(''); setInfo('');
  };
  const close = () => { if (!busy && !reading) onClose(); };
  const selected = versions.find(version => version.id === draft.sourceVersionId);
  const options = selected && !page.items.some(v => v.id === selected.id) ? [selected, ...page.items] : page.items;
  const eligible = options.filter(version => workingSourceEligible(version, draft.operation));
  return <Modal title={WORKING_OPERATION_LABELS[draft.operation]} wide onClose={close}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (submitting.current || !confirmed) return;
      setError(''); setInfo(''); setConflict(false);
      try {
        if (!writable || blockedReason) throw new Error(blockedReason || '当前角色或项目状态不能建立工作版本。');
        const body = workingVersionRequest(draft, versions);
        submitting.current = true; setBusy(true);
        const created = await workingVersionApi.create(asset.id, body);
        if (!active.current) return;
        try { sessionStorage.removeItem(key); } catch { /* Local draft cleanup is optional. */ }
        onCreated(created);
      } catch (cause) {
        if (active.current) { setError(apiMessage(cause)); setConflict(cause instanceof ApiClientError && cause.status === 409); }
      } finally { submitting.current = false; if (active.current) setBusy(false); }
    }}>
      <Notice tone="info">{draft.operation === 'CONTINUE_REPAIR'
        ? '以已通过检查的候选建立新工作输入，重新分析剩余缺损，再选择下一条边界。不会直接重复上一方案。'
        : draft.operation === 'RESTORE_INPUT' ? '从所选历史版本建立新的工作输入。历史记录、原始文件与已有归档保持不变；这不是覆盖式撤销。'
        : '预处理只生成独立工作版本，可能删除面、调整绕序或移动顶点。处理后必须核对诊断与尺寸；不会修改原始文件。'}</Notice>
      <label className="live-field">作为新输入的版本<StudioSelect aria-label="派生输入来源版本" disabled={busy || reading || !writable} value={draft.sourceVersionId}
        onValueChange={value => patch({ sourceVersionId: value })} options={eligible.map(version => ({
          value: version.id, label: `${version.kind === 'CANDIDATE' ? '候选' : version.kind === 'CANONICAL' ? '工作版本' : '原始文件'} · ${version.id.slice(0, 8)}${version.id === asset.currentVersionId ? ' · 当前' : ''}`,
        }))} /></label>
      {page.controls}
      {!eligible.length && <Notice>当前没有符合条件的来源版本。继续修复需要已通过独立检查的候选；预处理与恢复需要原始或工作输入。</Notice>}
      {draft.operation === 'PREPROCESS' && <section className="live-section">
        <label className="live-checkbox"><input type="checkbox" disabled={busy || !writable} checked={draft.keepLargestComponent} onChange={event => patch({ keepLargestComponent: event.target.checked })} /><span>仅保留最大连通部件（会删除其他部件，请先确认其不是物品组成部分）</span></label>
        <label className="live-checkbox"><input type="checkbox" disabled={busy || !writable} checked={draft.repairWinding} onChange={event => patch({ repairWinding: event.target.checked })} /><span>修正面绕序（不封闭设计开口）</span></label>
        <div className="live-field-row">
          <label className="live-field">保边降噪次数（0–5）<input type="number" min={0} max={5} step={1} required value={draft.denoiseIterations ?? '0'} disabled={busy || !writable} onChange={event => patch({ denoiseIterations: event.target.value })} /><small>固定边界、UV缝、材质接缝与锐边；0表示关闭。</small></label>
          <label className="live-field">降噪累计位移上限（mm）<input type="number" min={.001} max={2} step={.01} required value={draft.maxDisplacementMm ?? '.2'} disabled={busy || !writable} onChange={event => patch({ maxDisplacementMm: event.target.value })} /><small>仅约束降噪操作；普通平滑与简化另行计量。</small></label>
        </div>
        <label className="live-field">锐边保护角（10–80°）<input type="number" min={10} max={80} step={1} required value={draft.featureAngleDegrees ?? '35'} disabled={busy || !writable} onChange={event => patch({ featureAngleDegrees: event.target.value })} /></label>
        <details><summary className="live-muted">手动轴向调整与普通平滑</summary>
          <p className="live-muted">绕规范化原点按X→Y→Z旋转，不自动推断朝向，不改变单位。旋转会计入报告总位移。</p>
          <div className="live-field-row">{(['X', 'Y', 'Z'] as const).map(axis => {
            const field = `rotation${axis}` as 'rotationX' | 'rotationY' | 'rotationZ';
            return <label key={axis} className="live-field">{axis}旋转（°）<input type="number" min={-180} max={180} step={1} required value={draft[field] ?? '0'} disabled={busy || !writable} onChange={event => patch({ [field]: event.target.value })} /></label>;
          })}</div>
        <div className="live-field-row">
          <label className="live-field">平滑迭代次数（0–5）<input type="number" min={0} max={5} step={1} required value={draft.smoothingIterations} disabled={busy || !writable} onChange={event => patch({ smoothingIterations: event.target.value })} /><small>0表示不平滑。平滑会移动顶点，不保证扫描细节。</small></label>
          <label className="live-field">平滑强度（0–0.5）<input type="number" min={0} max={.5} step={.05} required value={draft.smoothingLambda} disabled={busy || !writable} onChange={event => patch({ smoothingLambda: event.target.value })} /></label>
        </div>
        </details>
        <label className="live-field">目标三角面数（可选）<input type="number" min={4} max={500000} step={1} value={draft.targetFaces} disabled={busy || !writable} onChange={event => patch({ targetFaces: event.target.value })} placeholder="留空表示不简化" /><small>简化会改变网格，不能作为提升真实扫描精度的依据。</small></label>
      </section>}
      <p className="live-muted">基于当前版本 {draft.expectedCurrentVersionId.slice(0, 8)} 提交。新输入发布后原待确认草案将失效，需要重新标记和规划。</p>
      {blockedReason && <Notice>{blockedReason}</Notice>}
      <label className="live-checkbox"><input type="checkbox" checked={confirmed} disabled={busy || reading || !writable} onChange={event => setConfirmed(event.target.checked)} /><span>我已核对来源版本与处理范围，同意生成独立工作输入并重新分析。</span></label>
      {error && <Notice>{error}</Notice>}
      {info && <Notice tone="info">{info}</Notice>}
      {conflict && <button type="button" className="live-text-button" disabled={busy || reading} onClick={async () => {
        const start = revision.current; setReading(true);
        try {
          const latest = await studioSnapshot(asset.id, draft.sourceVersionId);
          if (!active.current || start !== revision.current) return;
          const next = rebaseWorkingVersionDraft(draft, latest.currentVersionId);
          chosen.setData(latest);
          revision.current += 1;
          setDraft(next);
          setConfirmed(false); setError('');
          setConflict(false); setInfo('已读取最新输入，您的参数保留。请核对来源版本并重新确认；不会自动提交。');
        } catch (cause) { if (active.current) setError(apiMessage(cause)); }
        finally { if (active.current) setReading(false); }
      }}>{reading ? '正在读取…' : '读取最新版本，保留我的参数'}</button>}
      <footer className="live-form-actions"><span className="live-muted">关闭后参数保留在本标签页；失败不自动重发。</span><button type="button" className="live-btn secondary" disabled={busy || reading} onClick={close}>取消</button>
        <FormSubmit busy={busy} disabled={!writable || !!blockedReason || !eligible.length || !confirmed || reading || conflict}>建立工作输入并分析</FormSubmit></footer>
    </form>
  </Modal>;
}
