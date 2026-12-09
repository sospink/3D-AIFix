import { useEffect, useRef, useState } from 'react';
import { randomUuid } from '../../shared/runtime/browserCrypto';
import { displayName } from '../../domain/displayName';
import { ImportWizardPage } from './ImportWizardPage';
import { bindLocalModel, releaseServerModel } from '../../three/localModels';
import type { ImportWizardState, ScreenId } from '../../types';
import { apiMessage, liveApi } from '../production/api';
import type { Project } from '../production/types';
import { Confirm, useRemote } from '../production/ui';
import { browserUploadStore, readUploadDrafts, removeUploadDraft, saveUploadDraft } from './uploadDraftStore';
import { sameUploadMetadata, uploadResumable, type UploadDraft, type UploadProgress, type UploadSession } from './uploadSession';
import { hasImportInput } from './packageInput';

/** Data and upload lifecycle controller for the original four-step import view. */
export function LiveImportPage({ project, username, onCreated, onBack, canUpload: authorized }: { project: Project; username: string; onCreated: (assetId: string) => void; onBack: () => void; canUpload?: boolean }) {
  const [storage] = useState(browserUploadStore);
  const [step, setStep] = useState<'s05-1' | 's05-2' | 's05-3' | 's05-4'>('s05-1');
  const [wizard, setWizard] = useState<ImportWizardState>({ sourceMode: 'upload', project: displayName(project.name),
    sourceType: '本地导入', device: '', operator: '', files: [], unit: 'mm', upAxis: 'Y-Up', assetName: '' });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [paused, setPaused] = useState(false);
  const [storageNotice, setStorageNotice] = useState('');
  const [localDrafts, setLocalDrafts] = useState<UploadDraft[]>(() => readUploadDrafts(storage, username, project.id));
  const [sessionPage, setSessionPage] = useState(1);
  const [showLocalDrafts, setShowLocalDrafts] = useState(false);
  const [discard, setDiscard] = useState<UploadDraft | null>(null);
  const [selectedDraft, setSelectedDraft] = useState<UploadDraft | null>(null);
  const draftRef = useRef<UploadDraft | undefined>(undefined);
  const abort = useRef<AbortController | null>(null);
  const modelId = useRef<string | undefined>(undefined);
  const uploading = useRef(false);
  const mounted = useRef(true);
  const canUpload = authorized ?? (project.currentRole === 'OWNER' || project.currentRole === 'EDITOR');
  const sessions = useRemote(`${username}|${project.id}|${sessionPage}`, () => liveApi.uploadSessions(project.id, 'OPEN', sessionPage, 12));
  const sessionPages = sessions.data ? Math.max(1, Math.ceil(sessions.data.total / 12)) : undefined;
  useEffect(() => {
    if (sessionPages !== undefined && sessionPage > sessionPages) setSessionPage(sessionPages);
  }, [sessionPage, sessionPages]);
  const refreshDrafts = () => setLocalDrafts(readUploadDrafts(storage, username, project.id));
  const remember = (draft: UploadDraft) => {
    draftRef.current = draft;
    if (!saveUploadDraft(storage, username, project.id, draft) && mounted.current) {
      setStorageNotice('浏览器无法保存上传记录。当前仍可上传；刷新后可在待上传列表中重新选择原文件继续。');
    }
    if (mounted.current) { setSelectedDraft(draft); refreshDrafts(); }
  };
  const forget = (draft: UploadDraft) => {
    removeUploadDraft(storage, username, project.id, draft.idempotencyKey);
    if (draftRef.current?.idempotencyKey === draft.idempotencyKey) draftRef.current = undefined;
    if (mounted.current) { setSelectedDraft(previous => previous?.idempotencyKey === draft.idempotencyKey ? null : previous); refreshDrafts(); }
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abort.current?.abort();
      if (modelId.current) releaseServerModel('', [modelId.current]);
    };
  }, []);
  useEffect(() => {
    if (!canUpload && uploading.current) abort.current?.abort();
  }, [canUpload]);
  const update = (patch: Partial<ImportWizardState>) => {
    if ('parsedModel' in patch) {
      const nextId = patch.parsedModel?.id;
      if (modelId.current && modelId.current !== nextId) releaseServerModel('', [modelId.current]);
      modelId.current = nextId;
    }
    const resume = draftRef.current;
    if (patch.parsedModel && resume) {
      patch = { ...patch, assetName: resume.name, unit: resume.units,
        upAxis: resume.upAxis === 'Z' ? 'Z-Up' : 'Y-Up', sourceType: resume.sourceType === 'SCAN' ? '真实扫描' : '本地导入', unitConfirmed: false };
      bindLocalModel(patch.parsedModel!.id, patch.parsedModel!.id, patch.upAxis!);
    } else if ((patch.packageInput || patch.deferredModel) && resume) {
      patch = { ...patch, assetName: resume.name, unit: resume.units,
        upAxis: resume.upAxis === 'Z' ? 'Z-Up' : 'Y-Up', sourceType: resume.sourceType === 'SCAN' ? '真实扫描' : '本地导入', unitConfirmed: false };
    }
    setWizard(previous => ({ ...previous, ...patch }));
    setError('');
  };
  const navigate = (screen: ScreenId) => {
    if (busy) return;
    if (screen === 's04') onBack();
    else if (/^s05-[1-4]$/.test(screen)) setStep(screen as typeof step);
  };
  const upload = async () => {
    const file = wizard.files.find(item => item.role === '主模型')?.file;
    if (uploading.current || !canUpload || !file || !hasImportInput(wizard) || !wizard.unitConfirmed || !wizard.assetName.trim()) return;
    uploading.current = true; setBusy(true); setPaused(false); setError('');
    const controller = new AbortController(); abort.current = controller;
    try {
      const asset = await uploadResumable({
        file, metadata: { projectId: project.id, name: wizard.assetName.trim(), units: wizard.unit, upAxis: wizard.upAxis === 'Z-Up' ? 'Z' : 'Y',
          sourceType: wizard.sourceType === '真实扫描' ? 'SCAN' : 'LOCAL_IMPORT' },
        draft: draftRef.current, findDraft: metadata => readUploadDrafts(storage, username, project.id).find(item => sameUploadMetadata(item, metadata)),
        signal: controller.signal, onDraft: remember,
        onProgress: value => { if (mounted.current) setProgress(value); },
        transport: { create: liveApi.createUploadSession, get: liveApi.uploadSession, chunk: liveApi.uploadChunk, complete: liveApi.completeUpload },
      });
      if (controller.signal.aborted || !mounted.current) return;
      if (draftRef.current) forget(draftRef.current);
      onCreated(asset.id);
    } catch (cause) {
      if (!mounted.current) return;
      if (controller.signal.aborted) {
        setPaused(true); setError('上传已暂停，已确认的分块会保留24小时。继续时将核对会话；若已完成，只会返回原资产。');
      } else setError(apiMessage(cause));
      sessions.reload();
    } finally {
      uploading.current = false;
      if (mounted.current) { setBusy(false); abort.current = null; }
    }
  };
  const resumable = showLocalDrafts
    ? localDrafts.map(draft => ({ draft, uploadedBytes: undefined, expiresAt: undefined }))
    : (sessions.data?.items ?? []).map((session: UploadSession) => {
      const local = localDrafts.find(item => item.sessionId === session.id);
      const draft: UploadDraft = local ?? { projectId: session.projectId, name: session.name, filename: session.filename,
        sizeBytes: session.sizeBytes, sha256: session.sha256, units: session.units, upAxis: session.upAxis, sourceType: session.sourceType,
        sessionId: session.id, idempotencyKey: randomUuid(), createdAt: session.createdAt };
      return { draft, uploadedBytes: session.uploadedBytes, expiresAt: session.expiresAt };
    });
  return <><ImportWizardPage step={step} wizard={wizard} onUpdateWizard={update} onNavigate={navigate}
    onCreateAsset={() => void upload()} production={{
      busy, error, canUpload, onCancel: () => abort.current?.abort(), progress, paused, storageNotice,
      selectedUpload: selectedDraft,
      onCancelSession: selectedDraft ? () => setDiscard(selectedDraft) : undefined,
      resumable: { items: resumable, loading: !showLocalDrafts && sessions.loading, error: !showLocalDrafts && sessions.error ? apiMessage(sessions.error) : undefined,
        showLocalDrafts, onChooseLocal: setShowLocalDrafts,
        page: showLocalDrafts ? 1 : sessionPage, pageCount: showLocalDrafts ? 1 : sessionPages ?? 1,
        onPage: setSessionPage, onReload: showLocalDrafts ? refreshDrafts : sessions.reload,
        onSelect: draft => {
          draftRef.current = draft; setSelectedDraft(draft); setProgress(null); setPaused(false); setError('');
          if (modelId.current) { releaseServerModel('', [modelId.current]); modelId.current = undefined; }
          setWizard(previous => ({ ...previous, assetName: draft.name, unit: draft.units, upAxis: draft.upAxis === 'Z' ? 'Z-Up' : 'Y-Up',
            sourceType: draft.sourceType === 'SCAN' ? '真实扫描' : '本地导入',
            parsedModel: undefined, packageInput: undefined, deferredModel: undefined, files: [], unitConfirmed: false }));
        },
        onCancel: setDiscard,
      },
    }} />
    {discard && <Confirm title="取消待上传会话" description={`取消“${discard.name}”的待上传分块。不会删除已完成的资产；服务端会先核对当前状态。`}
      action="确认取消上传" danger disabled={!canUpload} disabledReason="当前项目状态或角色不允许取消上传。请联系项目所有者处理。"
      onClose={() => setDiscard(null)} onConfirm={async () => {
        const session = discard.sessionId ? await liveApi.uploadSession(discard.sessionId) : await liveApi.createUploadSession({
          projectId: discard.projectId, name: discard.name, filename: discard.filename, sizeBytes: discard.sizeBytes,
          sha256: discard.sha256, units: discard.units, upAxis: discard.upAxis, sourceType: discard.sourceType, idempotencyKey: discard.idempotencyKey,
        });
        if (session.status === 'COMPLETED') {
          throw new Error('此会话已完成，不能取消。请重新选择原文件并继续，以进入已经创建的资产。');
        }
        await liveApi.cancelUpload(session.id); forget(discard); setProgress(null); setPaused(false); setError(''); sessions.reload();
      }} />}
  </>;
}
