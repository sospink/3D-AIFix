import { useEffect, useRef, useState } from 'react';
import { randomUuid } from '../../shared/runtime/browserCrypto';
import { Sparkles } from 'lucide-react';
import { StudioSelect } from '../../components/StudioSelect';
import { apiMessage, liveApi } from '../production/api';
import { activeJob, bytesLabel, Confirm, dateLabel, ErrorState, Modal, Notice, Pagination, Pending, Status, useRefresh, useRemote } from '../production/ui';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import { canQuoteVisionRequest, referenceVisionEnabled, readPendingVisionSubmission, readVisionNoteDraft, readVisualObservations, visualObservationExcerpt, type PendingVisionSubmission, type VisionNoteDraft } from './referenceVision';
import type { ReferenceVisionBinding, ReferenceVisionRequest } from './referenceVisionTypes';
import { ApiClientError } from '../../shared/api/client';
import { usePlatformStatus } from '../platform/PlatformStatusProvider';

const presetModel = 'reform-preset-v1';

export function ReferenceVisionDialog({ binding: b, initialReferenceId = '', onClose }: {
  binding: ReferenceVisionBinding; initialReferenceId?: string; onClose: () => void;
}) {
  const access = useDownloadAccess(), permitted = access.allowed('REFERENCE');
  const { preset, ready: modeKnown } = usePlatformStatus();
  const scope = `${encodeURIComponent(b.username)}:${b.projectId}:${b.assetId}:${b.versionId}`;
  const [referenceId, setReferenceId] = useState(initialReferenceId), [filter, setFilter] = useState(initialReferenceId || 'ALL');
  const [page, setPage] = useState(1), [requestId, setRequestId] = useState(''), [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [confirmed, setConfirmed] = useState(false);
  const [storageNotice, setStorageNotice] = useState('');
  const [manual, setManual] = useState<VisionNoteDraft | null>(null), [confirmAction, setConfirmAction] = useState<'APPLY' | 'CANCEL' | null>(null);
  const [pending, setPending] = useState<PendingVisionSubmission | null>(null);
  type PendingSwitch = { type: 'close' } | { type: 'record' | 'image'; id: string };
  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitch | null>(null);
  const requestLock = useRef(false), postAbort = useRef<AbortController | null>(null), mounted = useRef(true);
  const callbacks = useRef(b); callbacks.current = b;
  const source = b.references.find(item => item.id === referenceId && item.kind === 'IMAGE' && item.file);
  const images = b.references.filter(item => item.kind === 'IMAGE' && item.file);
  const capabilities = useRemote(`reference-vision-capability|${scope}|${preset}`, liveApi.resources);
  const capability = capabilities.data?.referenceVision;
  const available = modeKnown && preset === (capability?.model === presetModel) &&
    referenceVisionEnabled(capability) && !capabilities.error && !capabilities.loading;
  const history = useRemote(`${scope}|${filter}|${page}|${access.cacheKey}`, () => permitted ?
    liveApi.referenceVisionRequests(b.assetId, b.versionId, filter === 'ALL' ? null : filter, page, 12) :
    Promise.resolve({ items: [], total: 0, page: 1, size: 12 }));
  const detail = useRemote(`${scope}|${requestId}|${access.cacheKey}`, () => permitted && requestId ? liveApi.referenceVisionRequest(requestId) : Promise.resolve(null));
  const request = detail.data?.assetId === b.assetId && detail.data?.assetVersionId === b.versionId && detail.data?.projectId === b.projectId ? detail.data : null;
  const presetResult = request?.model === presetModel;
  const result = readVisualObservations(request?.result);
  const resultKey = JSON.stringify(request?.result ?? null);
  const running = !!request && activeJob(request.status);
  const pendingKey = `reform:vision-pending:${scope}:${referenceId}${preset ? ':preset' : ''}`;
  const manualKey = request ? `reform:vision-note:${scope}:${request.id}` : '';
  const manualDirty = !!manual && !!manual.description.trim() && !request?.appliedReferenceId;
  const sourceForResult = request ? b.references.find(item => item.id === request.referenceId && item.file?.sha256 === request.sourceSha256) : undefined;
  const contextMatches = !!request && request.contextRevision === b.revision;
  const canApply = permitted && b.canApply && !detail.error && !detail.loading && canQuoteVisionRequest(request, b.references, b.revision);
  const limit = capability?.maxManualNoteChars ?? 1600;
  useRefresh(detail.reload, permitted && running && !detail.error, 3000);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; postAbort.current?.abort(); callbacks.current.onDirtyChange(false); };
  }, []);
  useEffect(() => { b.onDirtyChange(manualDirty); }, [manualDirty, b.onDirtyChange]);
  useEffect(() => {
    setConsent(false);
    try { setPending(referenceId ? readPendingVisionSubmission(sessionStorage.getItem(pendingKey), referenceId) : null); } catch { setPending(null); }
  }, [referenceId, source?.file?.sha256, b.revision, capability?.model, capability?.provider, pendingKey]);
  useEffect(() => {
    if (!request || request.status !== 'COMPLETED' || !result || request.appliedReferenceId) { setManual(null); setConfirmed(false); return; }
    let stored: VisionNoteDraft | null = null;
    try { stored = readVisionNoteDraft(sessionStorage.getItem(manualKey), request.id, request.sourceSha256); } catch { /* In-memory edits remain usable. */ }
    setManual(stored?.contextRevision === request.contextRevision ? stored : { requestId: request.id, sourceSha256: request.sourceSha256, contextRevision: request.contextRevision, title: '人工引用AI识图建议', description: '' });
    setConfirmed(false);
  }, [request?.id, request?.sourceSha256, request?.status, request?.appliedReferenceId, manualKey, resultKey]);
  useEffect(() => {
    if (!manualKey) return;
    try { if (manualDirty && manual) sessionStorage.setItem(manualKey, JSON.stringify(manual)); else sessionStorage.removeItem(manualKey); } catch { /* Do not lose the open form when sessionStorage is blocked. */ }
  }, [manual, manualDirty, manualKey]);
  useEffect(() => {
    if (!pending || !history.data) return;
    const found = history.data.items.find(item => item.idempotencyKey === pending.idempotencyKey && item.referenceId === pending.referenceId && item.sourceSha256 === pending.sourceSha256);
    if (found) {
      setRequestId(found.id); setPending(null);
      try { sessionStorage.removeItem(pendingKey); } catch { /* The server history is authoritative. */ }
    }
  }, [history.data, pending?.idempotencyKey, pendingKey]);
  useEffect(() => {
    if (request && !activeJob(request.status)) { callbacks.current.onTaskChange(); history.reload(); }
  }, [request?.id, request?.status]);
  useEffect(() => { if (!permitted) { postAbort.current?.abort(); setConsent(false); setConfirmed(false); } }, [permitted, access.cacheKey]);
  const applySwitch = (next: PendingSwitch) => {
    if (next.type === 'close') { onClose(); return; }
    if (next.type === 'record') {
      setRequestId(next.id);
    } else {
      setReferenceId(next.id); setRequestId(''); setConsent(false);
    }
    setConfirmed(false); setError('');
  };
  const requestSwitch = (next: PendingSwitch) => {
    if (manualDirty) setPendingSwitch(next);
    else applySwitch(next);
  };
  const close = () => requestSwitch({ type: 'close' });
  const switchRequest = (id: string) => { if (id !== requestId) requestSwitch({ type: 'record', id }); };
  const start = async () => {
    if (requestLock.current || !available || !source?.file || !consent || !permitted || !b.canRequest || running) return;
    const attempt = pending ?? { referenceId, sourceSha256: source.file.sha256, revision: b.revision, idempotencyKey: randomUuid(), expectedProvider: capability!.provider, expectedModel: capability!.model };
    const recoveringUnknown = !!pending;
    if (attempt.sourceSha256 !== source.file.sha256 || attempt.revision !== b.revision) return setError('上次结果未知的提交绑定了不同的原图或上下文版本。请先刷新历史核对，系统不会自动产生新的模型调用。');
    requestLock.current = true; setBusy(true); setError(''); setPending(attempt);
    setPage(1); setFilter(referenceId);
    try { sessionStorage.setItem(pendingKey, JSON.stringify(attempt)); } catch { setStorageNotice('当前浏览器不能保留请求号，请保持本窗口；连接中断后先从历史核对原请求，不要重复发起新的图像调用。'); }
    const controller = new AbortController(); postAbort.current = controller;
    try {
      const created = await liveApi.createReferenceVisionRequest(b.assetId, b.versionId, referenceId, attempt.revision, attempt.idempotencyKey, attempt.expectedProvider, attempt.expectedModel, controller.signal);
      if (created.projectId !== b.projectId || created.assetId !== b.assetId || created.assetVersionId !== b.versionId || created.referenceId !== referenceId || created.sourceSha256 !== source.file.sha256) throw new Error('服务端返回的图像来源与当前记录不一致，请暂停使用并核对历史。');
      if (created.provider !== attempt.expectedProvider || created.model !== attempt.expectedModel) throw new Error('返回的AI路线与本次明确同意的提供商或模型不一致，请暂停使用并核对任务记录。');
      if (!mounted.current || controller.signal.aborted) return;
      setRequestId(created.id); setPending(null); setConsent(false); history.reload(); b.onTaskChange();
      try { sessionStorage.removeItem(pendingKey); } catch { /* Idempotent history lookup still remains possible. */ }
    } catch (cause) {
      if (mounted.current) {
        const rejectedBeforeCreation = !recoveringUnknown && cause instanceof ApiClientError && cause.status >= 400 && cause.status < 500;
        if (rejectedBeforeCreation) {
          setPending(null);
          try { sessionStorage.removeItem(pendingKey); } catch { /* The explicit server rejection remains visible. */ }
          capabilities.reload();
        }
        setError(rejectedBeforeCreation ? `${apiMessage(cause)} 本次新提交被服务端拒绝，请核对当前权限、版本和能力后重新明确同意。` : `${apiMessage(cause)} 若提交结果未知，请先刷新历史，或重新同意后使用同一请求号核对提交；不会自动创建新请求。`);
        setConsent(false); history.reload();
      }
    }
    finally { requestLock.current = false; postAbort.current = null; if (mounted.current) setBusy(false); }
  };
  return <Modal title={preset ? '参考图预置说明与人工引用' : '参考图 AI 理解与人工引用'} wide onClose={close}>
    {!permitted ? <Notice tone="info">{access.reason('REFERENCE')}如需停止正在运行的理解，请关闭此窗口，到“修复任务”列表按项目编辑权限取消；无需读取原图或理解结果。</Notice> : <div className="flex flex-col gap-lg">
      <p className="live-muted"><Sparkles size={14} className="inline mr-1" />{preset
        ? '预置演示 · 已登记的样图按文件摘要匹配本地说明，其他图片仅提供缩略图尺寸和核对提示。结果经人工引用后才进入方案。'
        : '分析单张参考图的可见外观，结果仅为AI建议。不会测量尺寸、恢复唯一原貌或自动执行几何修复；未人工引用前不进入规划上下文。'}</p>
      {capabilities.error ? <ErrorState error={capabilities.error} retry={capabilities.reload} /> : !capabilities.data || capabilities.loading ? <Pending label="正在核对图像能力与数据去向" /> :
        !available || !capability ? <Notice tone="info">{capability?.reason || '当前未启用参考图理解，或当前提供商不支持此图像路径。'}可以查看已有记录，不能提交新图像。</Notice> :
          <section className="live-section"><h3 className="text-[14px] mb-2">本次图像与数据去向</h3>
            <StudioSelect aria-label="本次理解的参考图" value={referenceId} onValueChange={value => {
              if (value !== referenceId) requestSwitch({ type: 'image', id: value });
            }} disabled={busy || running} placeholder="选择一张当前参考图" options={images.map(image => ({ value: image.id, label: image.title }))} />
            {source?.file && <div className="my-3 text-[12px] text-text-secondary space-y-1"><p>{source.title} · {source.file.width} × {source.file.height}px · {bytesLabel(source.file.byteSize)}</p><p className="break-all font-technical text-[11px]">原图 SHA-256：{source.file.sha256}</p></div>}
            {!preset && <p className="live-muted break-words">本次提供商：{pending?.expectedProvider ?? capability.provider} · 本次模型：{pending?.expectedModel ?? capability.model}。本机代理可能继续转发至上游AI服务，不等同离线处理。</p>}
            {pending && (pending.expectedProvider !== capability.provider || pending.expectedModel !== capability.model) && <Notice tone="info">当前新请求默认配置已变为{capability.provider} / {capability.model}，本次只按原意图{pending.expectedProvider} / {pending.expectedModel}核对同一请求号；不会静默改用新模型。若原请求不存在且原配置已不可用，服务端会拒绝。</Notice>}
            <p className="live-muted">{preset
              ? '仅在平台内处理这张图，不向外部 AI 服务发送图片。'
              : `仅发送1张派生JPEG缩略图：最长边不超过${capability.maxImageEdge}px、最多${Math.round(capability.maxThumbnailBytes / 1024)}KiB；透明背景铺白、移除元信息，不自动应用EXIF方向。原图字节不发送、不改写，也不保存到全局Agent运行台。`}</p>
            {!b.canRequest && <Notice tone="info">{b.blockedReason || '当前项目、版本或权限不允许新建图像理解请求。'}</Notice>}
            {pending && <Notice tone="info">保留的提交请求号：{pending.idempotencyKey}。先刷新历史核对；若重试提交，只复用此请求号，不产生新的调用编号。</Notice>}
            <label className="live-checkbox my-3"><input type="checkbox" checked={consent} disabled={!source?.file || busy || running || !b.canRequest} onChange={event => setConsent(event.target.checked)} /><span className="break-words min-w-0">{preset
              ? '我同意在本地处理所选参考图，并会核对预置说明。'
              : `我同意本次将所选图片的派生缩略图发往${pending?.expectedProvider ?? capability.provider} / ${pending?.expectedModel ?? capability.model}，仅用于可见外观观察；我会核对其不确定性和限制。`}</span></label>
            <button type="button" className="live-btn" disabled={!source?.file || !consent || busy || running || !b.canRequest} onClick={() => void start()}>{busy ? '正在核对并提交…' : pending ? '以原请求号核对提交' : preset ? '获取预置说明' : '提交本次单图理解'}</button>
          </section>}
      <section className="live-section"><div className="live-section-header"><h3 className="text-[14px]">本版本理解记录</h3><button type="button" className="live-text-button" disabled={history.loading || busy} onClick={() => { history.reload(); if (requestId) detail.reload(); capabilities.reload(); }}>刷新历史与状态</button></div>
        <StudioSelect aria-label="图像理解历史范围" value={filter} onValueChange={value => { setFilter(value); setPage(1); }} options={[{ value: 'ALL', label: '本版本全部参考图（含已删除来源）' }, ...(referenceId ? [{ value: referenceId, label: '仅本次选择的参考图' }] : [])]} />
        {history.error ? <ErrorState error={history.error} retry={history.reload} /> : history.loading && !history.data ? <Pending label="正在读取图像理解历史" /> : <>
          {!history.data?.items.length && <p className="live-muted mt-3">暂无理解记录。没有任何图像会因打开此窗口而自动发送。</p>}
          {history.data?.items.map(item => <button type="button" key={item.id} onClick={() => switchRequest(item.id)} className={`w-full flex flex-wrap items-center justify-between gap-2 text-left p-3 rounded-sm border my-2 ${requestId === item.id ? 'border-primary bg-primary-container' : 'border-border-subtle bg-background'}`}><span className="min-w-0 text-[12px]"><span className="font-technical">{item.id.slice(0, 12)}</span> · {dateLabel(item.createdAt)}<span className="block text-text-muted">参考 {item.referenceId.slice(0, 8)} · 原图 {item.sourceSha256.slice(0, 12)}… · {item.requestedBy}{item.appliedReferenceId ? ' · 已人工引用' : ''}</span></span><Status value={item.status} /></button>)}
          {history.data && <Pagination page={page} size={12} total={history.data.total} change={setPage} />}
        </>}
      </section>
      {requestId && <section className="live-section">{detail.error ? <ErrorState error={detail.error} retry={detail.reload} /> : detail.data && !request ? <Notice>请求来源不属于当前项目与工作版本，未展示或引用其结果。</Notice> : !request ? <Pending label="正在读取所选请求" /> : <>
        <div className="live-section-header"><h3 className="text-[14px]">{presetResult ? '预置说明' : 'AI建议'} · 待人工核对</h3><Status value={request.status} /></div>
        <p className="live-muted">{request.provider} / {request.model} · {request.requestedBy}于{dateLabel(request.consentAt)}明确同意 · 绑定上下文 r{request.contextRevision}</p><p className="font-technical text-[11px] text-text-muted break-all">原图 SHA-256：{request.sourceSha256}</p>
        {request.normalization && <p className="live-muted break-all">{presetResult ? '本地缩略图' : '实际发送'}：{request.normalization.width} × {request.normalization.height}px JPEG · {bytesLabel(request.normalization.byteSize)} · 派生 SHA-256 {request.normalization.sha256}</p>}
        {running && <Notice tone="info">{request.status === 'QUEUED' ? '已排队，等待图像服务领取。' : request.status === 'CANCEL_REQUESTED' ? '取消中，等待执行端确认。' : presetResult ? '正在匹配本地说明。' : '图像服务正在理解可见外观，尚未返回结果；没有可报告的百分比。'}关闭此窗口不会自动取消后台任务。</Notice>}
        {running && request.status !== 'CANCEL_REQUESTED' && <button type="button" className="live-btn secondary" disabled={!b.canCancel || busy} onClick={() => setConfirmAction('CANCEL')}>请求取消本次理解</button>}
        {request.status === 'FAILED' && <Notice>本次理解失败：{request.errorCode || '请查看任务状态'}。系统不会自动重发模型调用。若要重新分析，请重新勾选同意并提交一次新请求。</Notice>}
        {request.status === 'CANCELLED' && <Notice tone="info">本次理解已取消，没有可引用的结果；再次理解需要新的明确同意。</Notice>}
        {request.status === 'COMPLETED' && !result && <Notice>返回结果不符合观察、不确定性与限制的结构，暂不能显示或引用，请核对任务记录。</Notice>}
        {result && <div className="flex flex-col gap-3 mt-3">{([['observations', '可见观察'], ['uncertainties', '不确定性'], ['limitations', '限制']] as const).map(([key, title]) => <div key={key} className="p-3 bg-background border border-border-subtle rounded-sm"><h4 className="text-[13px] text-text-primary mb-1">{title}</h4>{result[key].length ? <ul className="list-disc pl-4 space-y-1 text-[12px] text-text-secondary">{result[key].map((text, index) => <li className="whitespace-pre-wrap break-words" key={index}>{text}</li>)}</ul> : <p className="live-muted">未列出额外不确定项，不代表没有识别误差。</p>}</div>)}</div>}
        {request.appliedReferenceId ? <Notice tone="info">此结果已由{request.appliedBy || '项目成员'}于{dateLabel(request.appliedAt ?? undefined)}引用为普通项目文字资料。引用ID：{request.appliedReferenceId}；若该NOTE后来被移除，不会自动恢复。<span className="block whitespace-pre-wrap">{request.appliedDescription}</span></Notice> :
          request.status === 'COMPLETED' && result && manual && <section className="mt-4 flex flex-col gap-3"><h4 className="text-[14px]">人工引用说明 · 尚未发布</h4>
            {(!sourceForResult || !contextMatches || !request.applicable) && <Notice tone="info">来源图片已移除、当前版本或上下文修订已变化，此历史结果不能直接引用。人工草稿仍保留；请先核对最新上下文，必要时在当前版本重新授权一次理解。</Notice>}
            <button type="button" className="live-text-button self-start" disabled={busy} onClick={() => { b.onReloadContext(); detail.reload(); history.reload(); }}>重新核对上下文与请求，保留人工说明</button>
            {!b.canApply && <Notice tone="info">{b.blockedReason || '当前状态只允许查看结果，不能修改版本参考。'}</Notice>}
            <button type="button" className="live-text-button self-start" disabled={busy || !canApply} onClick={() => { try { setManual({ ...manual, description: visualObservationExcerpt(result, limit, presetResult) }); setConfirmed(false); setError(''); } catch (cause) { setError(apiMessage(cause)); } }}>将{presetResult ? '预置说明' : '可见观察'}填入本机草稿（仍待核对）</button>
            <label className="live-field">人工引用说明<textarea rows={5} maxLength={limit} value={manual.description} disabled={busy || !permitted || !b.canApply} onChange={event => { setManual({ ...manual, description: event.target.value }); setConfirmed(false); }} aria-describedby="vision-note-boundary" /></label>
            <p id="vision-note-boundary" className="live-muted">最多{limit}字。保存后标题固定为“人工引用AI识图建议”，自动附请求号、提供商、模型和原图SHA来源。此段文字将成为普通项目NOTE，项目可见成员均可读取；原图访问权限不再限制这段已发布文字。</p>
            <label className="live-checkbox"><input type="checkbox" checked={confirmed} disabled={!canApply || busy || !manual.description.trim()} onChange={event => setConfirmed(event.target.checked)} /><span>我已核对并编辑上述说明，理解其将按普通文字参考公开给项目成员；它不是实测、原貌结论或几何硬约束。</span></label>
            <button type="button" className="live-btn" disabled={!canApply || !confirmed || !manual.description.trim() || busy || manual.contextRevision !== request.contextRevision} onClick={() => setConfirmAction('APPLY')}>确认后保存为人工文字参考</button>
          </section>}
      </>}</section>}
      {error && <Notice>{error}</Notice>}
      {storageNotice && <Notice tone="info">{storageNotice}</Notice>}
      {busy && <Notice tone="info">正在提交这一次授权请求。关闭窗口只会停止等待，后台可能已创建任务；之后请先核对历史，不要重复发起新的模型调用。</Notice>}
    </div>}
    {confirmAction && request && <Confirm title={confirmAction === 'CANCEL' ? '取消本次图像理解' : '发布人工引用文字参考'}
      description={confirmAction === 'CANCEL' ? presetResult ? '将请求停止匹配预置说明，结果以服务端最终状态为准。' : '将请求执行端停止本次图像理解，已发往AI服务的数据无法撤回；结果是否取消以服务端最终状态为准。' : '引用后成为项目文字资料，项目可见成员均可读取；原图访问权限不再限制这段已发布文字。原图不改写，当前上下文增加一条NOTE并使旧草案失效，不自动执行几何修复。'}
      action={confirmAction === 'CANCEL' ? '确认请求取消' : '确认发布人工文字参考'} danger={confirmAction === 'CANCEL'}
      disabled={!permitted || busy || confirmAction === 'APPLY' && (!canApply || !confirmed || !manual?.description.trim()) || confirmAction === 'CANCEL' && !b.canCancel}
      onClose={() => setConfirmAction(null)} onConfirm={async () => {
        if (confirmAction === 'CANCEL') { await liveApi.cancel(request.taskId); detail.reload(); history.reload(); b.onTaskChange(); }
        else if (manual) {
          try {
            await b.onApply(request.id, request.contextRevision, manual.description.trim());
            setManual(null); setConfirmed(false); detail.reload(); history.reload();
            try { sessionStorage.removeItem(manualKey); } catch { /* The server NOTE is authoritative. */ }
          } catch (cause) { setError(apiMessage(cause)); throw cause; }
        }
      }} />}
    {pendingSwitch && <Confirm
      title={pendingSwitch.type === 'close' ? '关闭人工引用说明？' : pendingSwitch.type === 'record' ? '切换理解记录？' : '切换参考图？'}
      description="当前人工引用说明尚未保存，草稿会保留在本标签页。"
      action={pendingSwitch.type === 'close' ? '保留草稿并关闭' : '保留草稿并切换'}
      onClose={() => setPendingSwitch(null)} onConfirm={async () => applySwitch(pendingSwitch)} />}
  </Modal>;
}
