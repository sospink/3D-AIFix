import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertCircle, Box, Check, ChevronLeft, ChevronRight, CloudOff, LoaderCircle, RotateCcw, X } from 'lucide-react';
import { apiMessage } from './api';
import { isServiceUnavailable } from '../../shared/api/client';

export const labels: Record<string, string> = {
  UPLOADED: '已上传', QUEUED: '排队中', RUNNING: '执行中', COMPLETED: '执行完成', FAILED: '失败',
  CANCEL_REQUESTED: '取消中', CANCELLED: '已取消', READY: '就绪', ANALYZING: '分析中',
  ANALYZED: '分析完成', PLANNING: '方案生成中', REPAIRING: '修复中', REVIEW_PENDING: '待评审', AWAITING_REVIEW: '待评审',
  ADOPTED: '已采用', REJECTED: '已驳回', ARCHIVED: '已归档', DRAFT: '待确认', APPROVED: '已确认',
  DRAFT_REQUIRES_REVIEW: '草案待确认', STALE: '已过时', SOURCE: '原始模型', CANONICAL: '工作版本',
  CANDIDATE: '候选版本', OWNER: '项目所有者', EDITOR: '操作员', REVIEWER: '评审员', VIEWER: '访客',
  ADMIN: '团队管理员', MEMBER: '团队成员', ANALYZE_MODEL: '网格分析', REPAIR_MODEL: '几何修复',
  AGENT_PLAN: 'AI 方案规划', REFERENCE_VISION: '参考图AI理解', SYSTEM_PROBE: '运行探针', ADOPT: '采用', REJECT: '驳回',
  GENERATING: '方案生成中', SUCCEEDED: '已完成',
  multi_boundary_patch_v1: '多边界补片与退化面清理', topology_cleanup_v1: '退化面清理', planar_patch_v1: '平面局部补洞', cylindrical_patch_v1: '圆柱曲面补全',
  mirror_patch_v1: '对称结构补全', radial_shell_patch_v1: '环向内外壳补全', freeform_patch_v1: '局部自由曲面补全', local_symmetry_patch_v1: '局部对应部件补建 · 研究', manual_review: '人工复核',
};
export const label = (value: string | undefined) => value ? labels[value] ?? value : '—';
export const dateLabel = (value: string | undefined) => value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';
export const bytesLabel = (bytes: number) => bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : (bytes / 1024).toFixed(1) + ' KB';
export const activeJob = (status: string) => ['QUEUED', 'RUNNING', 'CANCEL_REQUESTED'].includes(status);

export function Status({ value }: { value: string }) {
  const tone = ['FAILED', 'REJECTED'].includes(value) ? 'error' : ['COMPLETED', 'ADOPTED', 'ARCHIVED', 'READY'].includes(value) ? 'success' : activeJob(value) || ['DRAFT', 'DRAFT_REQUIRES_REVIEW'].includes(value) ? 'warning' : 'neutral';
  return <span className={`live-status ${tone}`}>{activeJob(value) && value !== 'QUEUED' ? <LoaderCircle size={12} className="live-spin" /> : <span className="live-status-dot" />}{label(value)}</span>;
}
export function Notice({ children, tone = 'error', id }: { children: ReactNode; tone?: 'error' | 'success' | 'info'; id?: string }) {
  return <div id={id} className={`live-notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'}><AlertCircle size={16} /><div>{children}</div></div>;
}
export function Empty({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return <div className="live-empty"><div className="live-error-state__icon" aria-hidden="true">{icon ?? <Box size={26} strokeWidth={1.4} />}</div><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>;
}
export function Pending({ label: text = '正在读取平台数据' }: { label?: string }) {
  return <div className="live-pending" role="status"><LoaderCircle className="live-spin" size={22} /><span>{text}</span></div>;
}
export function ErrorState({ error, retry }: { error: unknown; retry: () => void | Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [retryError, setRetryError] = useState<unknown>(null);
  const unavailable = isServiceUnavailable(retryError ?? error);
  return <section className="live-error-state" aria-label={unavailable ? '服务连接中断' : '内容加载失败'} aria-live="polite">
    <div className="live-error-state__icon" aria-hidden="true">{unavailable ? <CloudOff size={26} /> : <AlertCircle size={26} />}</div>
    <h2>{unavailable ? '暂时无法连接服务' : '暂时无法打开此内容'}</h2>
    <p>{unavailable ? '请稍后重新连接，或联系管理员检查服务运行情况。' : apiMessage(retryError ?? error)}</p>
    {unavailable && <small>当前页面地址会保留，连接恢复后可继续操作。</small>}
    <button type="button" className="live-btn secondary" disabled={busy} onClick={async () => {
      if (busy) return;
      setBusy(true); setRetryError(null);
      try { await retry(); } catch (nextError) { setRetryError(nextError); } finally { setBusy(false); }
    }}>{busy ? <LoaderCircle size={15} className="live-spin" /> : <RotateCcw size={15} />}{busy ? '正在连接…' : unavailable ? '重新连接' : '重试加载'}</button>
  </section>;
}
export function Modal({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    dialog?.showModal();
    const cancel = (event: Event) => { event.preventDefault(); close.current(); };
    dialog?.addEventListener('cancel', cancel);
    return () => { dialog?.removeEventListener('cancel', cancel); dialog?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={ref} className={`live-dialog ${wide ? 'wide' : ''}`} aria-label={title}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <header><h2>{title}</h2><button type="button" className="live-icon" aria-label="关闭对话框" onClick={onClose}><X size={18} /></button></header>
    <div className="live-dialog-content">{children}</div>
  </dialog>;
}
export function Confirm({ title, description, action, children, danger = false, disabled = false, disabledReason, onClose, onConfirm }: { title: string; description: string; action: string; children?: ReactNode; danger?: boolean; disabled?: boolean; disabledReason?: string; onClose: () => void; onConfirm: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const processing = useRef(false);
  const close = () => { if (!processing.current) onClose(); };
  const submit = async () => {
    if (disabled || processing.current) return;
    processing.current = true;
    setBusy(true); setError('');
    try { await onConfirm(); onClose(); }
    catch (e) { setError(apiMessage(e)); }
    finally { processing.current = false; setBusy(false); }
  };
  return <Modal title={title} onClose={close}>
    <p className="live-muted">{description}</p>{disabled && disabledReason && <Notice tone="info">{disabledReason}</Notice>}{error && <Notice>{error}</Notice>}
    {children && <fieldset disabled={busy}>{children}</fieldset>}
    <footer className="live-form-actions"><button type="button" className="live-btn secondary" disabled={busy} onClick={close}>返回</button>
      <button type="button" className={`live-btn ${danger ? 'danger' : ''}`} disabled={busy || disabled} onClick={submit}>{busy ? <LoaderCircle size={15} className="live-spin" /> : <Check size={15} />}{busy ? '正在处理' : action}</button></footer>
  </Modal>;
}
export function Pagination({ page, size, total, change }: { page: number; size: number; total?: number; change: (page: number) => void }) {
  const max = total === undefined ? undefined : Math.max(1, Math.ceil(total / size));
  useEffect(() => { if (max !== undefined && page > max) change(max); }, [page, max, change]);
  if (max === undefined) return null;
  const current = Math.min(page, max);
  return <nav aria-label="列表分页" className="live-pagination"><span aria-live="polite">共 {total} 条 · 第 {current} / {max} 页</span><div>
    <button type="button" className="live-icon" aria-label="上一页" disabled={current <= 1} onClick={() => change(current - 1)}><ChevronLeft size={17} /></button>
    <button type="button" className="live-icon" aria-label="下一页" disabled={current >= max} onClick={() => change(current + 1)}><ChevronRight size={17} /></button>
  </div></nav>;
}
export function FormSubmit({ busy, children, disabled }: { busy: boolean; children: ReactNode; disabled?: boolean }) {
  return <button type="submit" className="live-btn" disabled={busy || disabled}>{busy && <LoaderCircle size={15} className="live-spin" />}{busy ? '正在保存' : children}</button>;
}
export function useRemote<T>(key: string, load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState<unknown>(null), [loading, setLoading] = useState(true), [revision, setRevision] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loader = useRef(load); loader.current = load;
  useEffect(() => {
    let mounted = true;
    setLoading(true); setError(null);
    loader.current().then(value => { if (mounted) { setData(value); setLoadedKey(key); } }).catch(e => { if (mounted) setError(e); }).finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [key, revision]);
  return { data: loadedKey === key ? data : null, error, loading, reload: () => setRevision(v => v + 1), setData };
}
export function useSubmit() {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return { busy, error, setError, run: async (event: FormEvent | null, callback: () => Promise<unknown>) => {
    event?.preventDefault(); if (busy) return; setBusy(true); setError('');
    try { await callback(); } catch (e) { setError(apiMessage(e)); } finally { setBusy(false); }
  } };
}
export function useRefresh(refresh: () => void, enabled = true, milliseconds = 4000) {
  const callback = useRef(refresh); callback.current = refresh;
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') callback.current(); }, milliseconds);
    return () => window.clearInterval(timer);
  }, [enabled, milliseconds]);
}
