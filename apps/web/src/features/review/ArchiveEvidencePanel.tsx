import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { evidencePresentation, evidenceVerificationLabel } from '../../domain/archiveEvidence';
import { apiMessage, liveApi } from '../production/api';
import type { ArchiveEvidence, ArchiveEvidenceVerification } from '../production/types';
import { dateLabel, ErrorState, Notice, Pending } from '../production/ui';

export function EvidenceStatusChip({ status }: { status?: string }) {
  const view = evidencePresentation(status);
  return <span className={`live-status ${view.tone}`}>
    {status === 'PROCESSING' ? <LoaderCircle size={12} className="live-spin" /> : <span className="live-status-dot" />}
    {view.label}
  </span>;
}

function CopyValue({ name, value }: { name: string; value: string }) {
  const [message, setMessage] = useState('');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  return <div className="min-w-0 flex items-start gap-sm">
    <span className="min-w-0 flex-1 font-technical text-[11.5px] break-all">{value}</span>
    <button type="button" className="live-icon !w-[28px] !h-[28px]" aria-label={`复制${name}`} title={message || `复制${name}`}
      onClick={async () => {
        try {
          if (!navigator.clipboard) throw new Error('clipboard unavailable');
          await navigator.clipboard.writeText(value);
          if (mounted.current) setMessage('已复制');
        } catch { if (mounted.current) setMessage('复制不可用，请选择文本复制'); }
      }}>{message === '已复制' ? <Check size={13} className="text-success" /> : <Copy size={13} />}</button>
    <span role="status" className="sr-only">{message}</span>
  </div>;
}

/** Embedded in the original archive detail; state is remounted for each permission scope. */
export function ArchiveEvidencePanel({ archiveId, onChanged }: { archiveId: string; onChanged: () => void }) {
  const [data, setData] = useState<ArchiveEvidence | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [revision, setRevision] = useState(0);
  const [action, setAction] = useState<'verify' | 'retry' | null>(null);
  const [actionError, setActionError] = useState('');
  const [verification, setVerification] = useState<ArchiveEvidenceVerification | null>(null);
  const actionRequest = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const changed = useRef(onChanged); changed.current = onChanged;
  const lastStatus = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | null = null;
    let polling = true;
    const load = async () => {
      if (!active || request) return;
      const controller = new AbortController(); request = controller;
      try {
        const result = await liveApi.archiveEvidence(archiveId, controller.signal);
        if (!active || controller.signal.aborted) return;
        setData(result); setError(null);
        if (lastStatus.current !== null && lastStatus.current !== result.status) changed.current();
        lastStatus.current = result.status;
        polling = result.enabled && evidencePresentation(result.status).pending;
        if (polling) timer = setTimeout(() => {
          if (document.visibilityState === 'visible') void load();
        }, 5000);
      } catch (cause) {
        if (active && !controller.signal.aborted) {
          setData(null); setError(cause); polling = false;
        }
      } finally { if (request === controller) request = null; }
    };
    const visible = () => {
      if (document.visibilityState === 'visible' && polling) {
        clearTimeout(timer); void load();
      }
    };
    void load();
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false; clearTimeout(timer); request?.abort();
      document.removeEventListener('visibilitychange', visible);
    };
  }, [archiveId, revision]);
  useEffect(() => () => { actionRequest.current?.abort(); }, []);

  const run = async (kind: 'verify' | 'retry') => {
    if (locked.current) return;
    locked.current = true; setAction(kind); setActionError(''); setVerification(null);
    const controller = new AbortController(); actionRequest.current = controller;
    try {
      if (kind === 'verify') {
        const result = await liveApi.verifyArchiveEvidence(archiveId, controller.signal);
        if (!controller.signal.aborted) setVerification(result);
      } else {
        await liveApi.retryArchiveEvidence(archiveId, controller.signal);
        if (!controller.signal.aborted) { setRevision(value => value + 1); changed.current(); }
      }
    } catch (cause) {
      if (!controller.signal.aborted) { setActionError(apiMessage(cause)); setRevision(value => value + 1); }
    } finally {
      if (!controller.signal.aborted) { setAction(null); locked.current = false; }
      if (actionRequest.current === controller) actionRequest.current = null;
    }
  };
  const refresh = () => { setVerification(null); setRevision(value => value + 1); };
  return <section aria-label="区块链存证" className="flex flex-col gap-md pt-lg border-t border-border-subtle min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-sm">
      <h3 className="font-heading text-[15px] text-text-primary inline-flex items-center gap-sm"><ShieldCheck size={16} className="text-text-muted" />区块链存证</h3>
      {data && <EvidenceStatusChip status={data.status} />}
    </div>
    {error ? <ErrorState error={error} retry={refresh} /> : !data ? <Pending label="正在读取归档存证记录" /> : <>
      <p className="font-caption text-[12px] text-text-muted">保存本次归档与模型的摘要，用于溯源和一致性核验。存证结果不代替修复质量评审。</p>
      {data.status === 'NOT_REQUESTED' ? <p className="text-[12px] text-text-secondary">此归档未申请存证。仅功能启用后产生的新归档自动提交，历史记录不补录。</p> : <>
        {!data.enabled && evidencePresentation(data.status).pending && <Notice tone="info">存证服务当前已暂停。归档已保留，重新启用后继续处理。</Notice>}
        {data.status === 'PENDING' && <p role="status" className="text-[12px] text-text-secondary">本地归档已完成，等待后台提交。{data.nextAttemptAt ? `下次处理：${dateLabel(data.nextAttemptAt)}` : ''}</p>}
        {data.status === 'PROCESSING' && <p role="status" className="text-[12px] text-text-secondary">正在提交或核对链上记录，回执与摘要核验通过后才显示已存证。</p>}
        {(data.errorMessage || data.errorCode) && <Notice tone={data.status === 'FAILED' ? 'error' : 'info'}>{data.errorMessage || data.errorCode}{data.attempts !== undefined ? `（已尝试 ${data.attempts} 次）` : ''}</Notice>}
        <dl className="grid grid-cols-[88px_minmax(0,1fr)] sm:grid-cols-[104px_minmax(0,1fr)] gap-x-md gap-y-sm text-[12px] text-text-secondary items-start">
          {data.chainId !== undefined && <><dt className="text-text-muted">链 / 群组</dt><dd>{data.chainId} / {data.groupId ?? '—'}</dd></>}
          {data.blockNumber !== undefined && data.blockNumber !== null && <><dt className="text-text-muted">区块高度</dt><dd className="font-technical break-all">{data.blockNumber}</dd></>}
          {data.recordedAt && <><dt className="text-text-muted">存证时间</dt><dd>{dateLabel(data.recordedAt)}</dd></>}
          {([
            ['交易哈希', data.transactionHash], ['合约地址', data.contractAddress], ['存证账户', data.recorder],
            ['存证材料摘要', data.evidenceHash], ['原始模型摘要', data.sourceHash], ['修复模型摘要', data.resultHash],
          ] as const).map(([name, value]) => value ? <div key={name} className="contents"><dt className="text-text-muted">{name}</dt><dd className="min-w-0"><CopyValue name={name} value={value} /></dd></div> : null)}
        </dl>
        {actionError && <Notice>{actionError}</Notice>}
        {verification && <div className="rounded-sm bg-background border border-border-subtle p-md flex flex-col gap-sm" role="status" aria-live="polite">
          <p className={`text-[12.5px] ${verification.chainStatus === 'MATCH' ? 'text-success' : verification.chainStatus === 'MISMATCH' ? 'text-error' : 'text-text-secondary'}`}>{evidenceVerificationLabel('chain', verification.chainStatus)}</p>
          <p className={`text-[12.5px] ${verification.filesStatus === 'MATCH' ? 'text-success' : verification.filesStatus === 'MISMATCH' ? 'text-error' : 'text-text-secondary'}`}>{evidenceVerificationLabel('files', verification.filesStatus)}{verification.checkedFiles !== undefined ? ` · ${verification.checkedFiles} 个文件` : ''}</p>
          <p className="text-[12px] text-text-secondary">{verification.message}</p>
          <p className="text-[11px] text-text-muted">核验时间：{dateLabel(verification.checkedAt)}</p>
        </div>}
      </>}
      <div className="flex flex-wrap items-center gap-sm">
        <button type="button" className="live-btn secondary" disabled={!!action} onClick={refresh}><RefreshCw size={14} />刷新状态</button>
        {data.evidenceHash && <>
          <button type="button" className="live-btn secondary" disabled={!!action} onClick={() => void run('verify')}>
            {action === 'verify' ? <LoaderCircle size={14} className="live-spin" /> : <ShieldCheck size={14} />}{action === 'verify' ? '正在核验' : '核验存证与文件'}
          </button>
          <a className="live-btn secondary" href={`/api/v1/archives/${encodeURIComponent(archiveId)}/evidence/payload`} download><Download size={14} />下载存证材料</a>
        </>}
        {data.status === 'FAILED' && data.canRetry && <button type="button" className="live-btn" disabled={!!action || !data.enabled} onClick={() => void run('retry')}>
          {action === 'retry' ? <LoaderCircle size={14} className="live-spin" /> : <RefreshCw size={14} />}{action === 'retry' ? '正在申请重试' : '重试存证'}
        </button>}
      </div>
    </>}
  </section>;
}
