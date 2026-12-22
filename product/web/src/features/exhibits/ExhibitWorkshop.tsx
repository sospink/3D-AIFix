import { useEffect, useRef, useState, type ChangeEvent, type MutableRefObject } from 'react';
import { Camera, Upload, History } from 'lucide-react';
import { rememberGeneration, rememberReceipt, restoreGeneration, tabReceipts } from './pendingGeneration';
import { StudioSelect } from '../../components/StudioSelect';
import { SlidingTabs } from '../../components/SlidingTabs';
import { StudioAgentPanel } from '../../components/StudioAgentPanel';
import './WorkshopPanel.css';
import { ExhibitModelFiles } from './ExhibitModelFiles';
import { randomUuid } from '../../shared/runtime/browserCrypto';
import { ApiClientError, isServiceUnavailable } from '../../shared/api/client';
import { ExhibitGenerationControl, generationFailureMessage, generationLabel, stageLabel, stageLabels as statuses, terminal, type GenerationSubmission } from './ExhibitGenerationControl';
import { usePlatformStatus } from '../platform/PlatformStatusProvider';
import { apiMessage } from '../production/api';
import { Confirm, Modal, Notice, Pagination, useRefresh, useRemote } from '../production/ui';
import { exhibitApi } from './api';
import type { ExhibitCamera, ExhibitCatalogue, ExhibitMotion, ExhibitVersion, StageKind, ExhibitScene } from './types';

const choices = [
  { id: 'appearance', label: '外观' },
  { id: 'motion', label: '动作' },
  { id: 'scene', label: '场景' },
] as const;
const promptLabel: Record<StageKind, string> = {
  REFERENCE: '想要怎样的外观？',
  TEXTURE: '选中的参考图',
  MOTION: '动作描述',
  SCENE: '场景描述',
};
const presetOptions = {
  REFERENCE: ['青铜', '陶土', '白玉'],
  SCENE: ['雨后庭院', '晴日柱廊'],
  MOTION: ['展陈旋转'],
};
export function ExhibitWorkshop({
  version: v,
  catalogue,
  capture,
  cameraFrame,
  ready,
  canCaptureReference,
  admin,
  registerLeaveGuard,
  onSave,
  onPublish,
  onReload,
  onScenePreview,
  onStepChange,
  onClose,
}: {
  admin: boolean;
  registerLeaveGuard: (fn: () => boolean) => () => void;
  version: ExhibitVersion;
  catalogue: ExhibitCatalogue;
  capture: MutableRefObject<(() => Promise<File>) | null>;
  cameraFrame: MutableRefObject<(() => ExhibitCamera) | null>;
  ready: boolean;
  canCaptureReference: boolean;
  onSave: (v: ExhibitVersion) => void;
  onPublish: (v: ExhibitCatalogue) => void;
  onReload: () => void;
  onScenePreview: (s: ExhibitScene | null) => void;
  onStepChange?: (step: 'appearance' | 'motion' | 'scene') => void;
  onClose: () => void;
}) {
  const { preset, ready: modeKnown } = usePlatformStatus();
  const [submission, setSubmission] = useState<GenerationSubmission | undefined>(() => restoreGeneration(v.id));
  const pendingModeChanged = modeKnown && !!submission?.uncertain && !!submission.preset !== preset;
  const [selections, setSelections] = useState<Record<StageKind, string>>({
    REFERENCE: presetOptions.REFERENCE[0], SCENE: presetOptions.SCENE[0], MOTION: presetOptions.MOTION[0],
    TEXTURE: '', ...(submission?.preset ? { [submission.kind]: submission.prompt } : {}),
  });
  const [step, setStep] = useState<(typeof choices)[number]['id']>(submission?.kind === 'MOTION' ? 'motion' : submission?.kind === 'SCENE' ? 'scene' : 'appearance'),
    [title, setTitle] = useState(v.title);
  const [prompt, setPrompt] = useState<Record<StageKind, string>>({
    REFERENCE: '',
    TEXTURE: '',
    MOTION: '',
    SCENE: '', ...(submission && !submission.preset ? {[submission.kind]:submission.prompt}:{}),
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [confirm, setConfirm] = useState<'publish' | null>(null);
  const [publishMotion, setPublishMotion] = useState<ExhibitMotion>(v.motion);
  const [ownStage, setOwnStage] = useState<Partial<Record<StageKind, string>>>(() => tabReceipts(v.id));
  const [rejection, setRejection] = useState<{ kind: StageKind; message: string }>();
  const [history, setHistory] = useState(false),
    [restore, setRestore] = useState<ExhibitVersion | null>(null),
    [previewStage, setPreviewStage] = useState('');
  const [previewLayout, setPreviewLayout] = useState<ExhibitScene | null>(null);
  const [recordsPage, setRecordsPage] = useState(1);
  const [scenePage, setScenePage] = useState(1);
  const [versionPage, setVersionPage] = useState(1);
  const [reconcile, setReconcile] = useState(''),
    [providerId, setProviderId] = useState('');
  const [cancel, setCancel] = useState<string | null>(null);
  const dirty =
    title.trim() !== v.title || !!previewStage || Object.values(prompt).some((value) => !!value.trim());
  const allowExit = useRef(false);
  useEffect(
    () =>
      registerLeaveGuard(
        () => allowExit.current || !dirty,
      ),
    [dirty, registerLeaveGuard],
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const pending = useRef(false),
    picker = useRef<HTMLInputElement>(null),
    seen = useRef('');
  const pins = Object.values(ownStage);
  const stages = useRemote(`${v.id}|${pins.join(',')}`, () => exhibitApi.activity(v.id, pins));
  const records = useRemote(`${v.id}|${recordsPage}`, () => exhibitApi.history(v.id, recordsPage, 8));
  const scenes = useRemote(`${v.id}|${step}|${scenePage}`, () => step === 'scene' ? exhibitApi.history(v.id, scenePage, 4, true) : Promise.resolve(null));
  const published = useRemote(`${v.archiveId}|${history}|${versionPage}|${catalogue.headRevision}`,
    () => history ? exhibitApi.catalogue(v.archiveId, versionPage, 6) : Promise.resolve(null));
  const activityState = stages.data?.map(s => `${s.id}/${s.status}/${s.updatedAt}`).join('|');
  useEffect(() => {
    if (activityState) { records.reload(); if (step === 'scene') scenes.reload(); }
  }, [activityState]);
  const occupied = stages.data?.some((s) => !terminal.includes(s.status)) ?? false;
  useRefresh(stages.reload, !stages.error || isServiceUnavailable(stages.error),
    stages.error ? 10000 : occupied || submission?.uncertain ? 2500 : 15000);
  useEffect(() => {
    if (!submission?.uncertain) return;
    const controller = new AbortController();
    let timeout: number | undefined;
    const lookup = async () => {
      try {
        const receipt = await exhibitApi.receipt(v.id, submission.requestKey, controller.signal);
        if (controller.signal.aborted) return;
        if (receipt) {
          rememberReceipt(v.id, submission.kind, receipt.id);
          setOwnStage(previous => ({ ...previous, [submission.kind]: receipt.id }));
          setPrompt(previous => previous[submission.kind] === submission.prompt ? {...previous,[submission.kind]:''} : previous);
          rememberGeneration(v.id);
          setSubmission(undefined);
          stages.reload();
          return;
        }
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (!isServiceUnavailable(cause)) {
          setRejection({ kind: submission.kind, message: apiMessage(cause) });
          return;
        }
      }
      timeout = window.setTimeout(lookup, 5000);
    };
    void lookup();
    return () => { controller.abort(); window.clearTimeout(timeout); };
  }, [submission, v.id]);
  const fingerprint = (stages.data ?? [])
    .filter((s) => s.status === 'SUCCEEDED')
    .map((s) => s.id)
    .join(',');
  useEffect(() => {
    if (fingerprint && fingerprint !== seen.current) onReload();
    seen.current = fingerprint;
  }, [fingerprint]);
  useEffect(() => {
    setTitle(v.title);
  }, [v.title]);
  function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    void action()
      .catch((e) => setError(apiMessage(e)))
      .finally(() => {
        pending.current = false;
        setBusy(false);
      });
  }
  async function save(input: Partial<Pick<ExhibitVersion, 'motion' | 'scene' | 'title'>>) {
    const next = await exhibitApi.save(v, {
      motion: v.motion,
      scene: v.scene,
      title: title.trim() || v.title,
      ...input,
    });
    onSave(next);
    if ('scene' in input) {
      onScenePreview(next.scene);
      setPreviewStage('');
    }
  }
  async function upload(kind: 'REFERENCE' | 'COVER', file: File) {
    onSave(await exhibitApi.upload(v, kind, file));
  }
  async function generation(kind: StageKind) {
    if (!modeKnown || pendingModeChanged) return;
    const attempt: GenerationSubmission = submission?.kind === kind && submission.uncertain
      ? { ...submission, uncertain: false }
      : { kind, preset, started: Date.now(), revision: v.revision, prompt: preset ? selections[kind] : prompt[kind].trim(),
          requestKey: randomUuid(), referenceFileId: v.referenceUrl?.match(/\/files\/([^/]+)\/content/)?.[1],
          uncertain: false };
    rememberGeneration(v.id, attempt);
    setSubmission(attempt);
    setRejection(undefined);
    try {
      const receipt = await exhibitApi.generate({id: v.id, revision: attempt.revision}, kind, attempt.prompt, attempt.requestKey, attempt.referenceFileId, attempt.preset);
      rememberReceipt(v.id, kind, receipt.id);
      setOwnStage(previous => ({ ...previous, [kind]: receipt.id }));
      rememberGeneration(v.id);
      stages.setData((list) => [receipt, ...(list ?? []).filter((s) => s.id !== receipt.id)]);
      setSubmission(undefined);
    } catch (e) {
      if ((submission?.uncertain && e instanceof ApiClientError && e.code === 'REQUEST_NOT_SENT') ||
          (isServiceUnavailable(e) && !(e instanceof ApiClientError && e.code === 'REQUEST_NOT_SENT'))) {
        setSubmission({ ...attempt, uncertain: true });
      } else {
        rememberGeneration(v.id);
        setSubmission(undefined);
        setRejection({ kind, message: apiMessage(e) });
      }
      return;
    } finally {
      stages.reload();
    }
    setPrompt((prev) => ({ ...prev, [kind]: '' }));
  }
  const fileChanged = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (file) run(() => upload('REFERENCE', file));
  };
  function promptField(kind: keyof typeof presetOptions) {
    if (preset) {
      const label = { REFERENCE: '参考图色调', MOTION: '展示动作', SCENE: '场景样式' }[kind];
      return <label className="live-field">{label}
        <StudioSelect aria-label={label} disabled={locked} value={selections[kind]}
          options={presetOptions[kind].map(value => ({ value, label: value }))}
          onValueChange={value => setSelections(prev => ({ ...prev, [kind]: value }))} />
      </label>;
    }
    return (
      <label className="live-field">
        {promptLabel[kind]}
        <textarea
          className="studio-prompt-input"
          maxLength={1000}
          rows={3}
          disabled={busy || !!submission?.uncertain}
          value={prompt[kind]}
          onChange={(e) => setPrompt({ ...prompt, [kind]: e.target.value })}
          placeholder={
            kind === 'SCENE'
              ? '例如：让雕像走在雨后的石板庭院里'
              : kind === 'MOTION'
                ? '例如：向前走几步'
                : '例如：深褐色青铜，甲片边缘磨亮'
          }
        />
      </label>
    );
  }
  const locked = busy || occupied || !stages.data || !!stages.error || !!submission?.uncertain;
  function generateButton(kind: StageKind) {
    const stage = ownStage[kind] ? stages.data?.find((item) => item.id === ownStage[kind])
      : stages.data?.find((item) => item.kind === kind);
    const retrying = submission?.kind === kind && submission.uncertain;
    return (
      <ExhibitGenerationControl kind={kind} preset={preset} stage={stage} submission={submission?.kind === kind ? submission : undefined}
        rejection={rejection?.kind === kind ? rejection.message : undefined}
        disabled={
          !modeKnown || pendingModeChanged || (retrying ? busy || occupied || !stages.data || !!stages.error : locked ||
            (!preset && kind !== 'TEXTURE' && !prompt[kind].trim()) ||
            (['TEXTURE', 'REFERENCE'].includes(kind) && !v.referenceUrl))
        }
        onGenerate={() => run(() => generation(kind))}
        onResume={modeKnown && !preset && !stage?.preset && stage?.resumable && stage.revision === v.revision && !locked ? () => run(async () => {
          const receipt = await exhibitApi.resume(v, stage.id);
          stages.setData((list) => [receipt, ...(list ?? []).filter((s) => s.id !== receipt.id)]);
          stages.reload();
        }) : undefined}
      />
    );
  }
  const layouts = scenes.data?.items ?? [];
  const panelBody = useRef<HTMLDivElement>(null);
  const activeStage = stages.data?.find((stage) => !terminal.includes(stage.status));
  const status = submission ? statuses[submission.uncertain ? 'UNCONFIRMED' : 'REQUESTING'] : activeStage ? stageLabel(activeStage, preset)
    : busy ? '正在保存' : dirty ? '待保存' : '草稿';
  return (
    <StudioAgentPanel
      className="exhibit-workshop workshop-panel"
      label="展示版本制作台"
      title={preset ? '制作展示版本 · 预置演示' : '制作展示版本'}
      status={status}
      closeLabel="结束编辑，查看作品"
      onClose={onClose}
      tabs={<SlidingTabs
        ariaLabel="展示制作步骤"
        size="sm"
        value={step}
        items={[...choices]}
        onChange={(next) => {
          setStep(next);
          panelBody.current?.scrollTo({ top: 0 });
          onStepChange?.(next);
        }}
      />}
    >
      <div className="exhibit-workshop__body" ref={panelBody}>
        <div className="workshop-source"><span>采用版本</span><code>{v.sourceVersionId.slice(0, 8)}</code></div>
        {!modeKnown ? <p role="status">正在核对服务模式，暂不可提交生成任务。</p> :
          preset && <p className="live-muted">使用本地预置，不调用外部 AI 或 TokenHub，不计费。</p>}
        {modeKnown && activeStage && preset !== !!activeStage.preset && <Notice tone="info">
          {stageLabel(activeStage, preset)}。请在制作记录中取消，或恢复原模式后继续处理。
        </Notice>}
        {pendingModeChanged && <Notice tone="info">服务模式已切换，仅查询原请求回执。请在原模式下核对，避免重复提交。</Notice>}
        <label className="live-field">
          展示名称
          <input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
        </label>
        {title.trim() !== v.title && (
          <button
            className="live-text-button"
            disabled={locked || !title.trim()}
            onClick={() => run(() => save({ title: title.trim() }))}
          >
            保存名称
          </button>
        )}
        {step === 'appearance' && (
          <section>
            <h3>外观参考</h3>
            {v.referenceUrl && (
              <img className="exhibit-reference" src={v.referenceUrl} alt="已选中的外观参考图" />
            )}
            <div className="exhibit-buttons">
              <button
                className="live-btn secondary"
                disabled={locked}
                onClick={() => picker.current?.click()}
              >
                <Upload size={14} />
                上传参考图
              </button>
              <button
                className="live-btn secondary"
                disabled={locked || !canCaptureReference}
                onClick={() =>
                  run(async () => {
                    if (capture.current) await upload('REFERENCE', await capture.current());
                  })
                }
              >
                <Camera size={14} />
                从模型取景
              </button>
            </div>
            <input type="file" hidden ref={picker} accept="image/jpeg,image/png" onChange={fileChanged} />
            {preset && !v.referenceUrl && <p>请先从模型取景，或上传参考图。</p>}
            {promptField('REFERENCE')}
            {generateButton('REFERENCE')}
            <h3>全身材质</h3>
            <ExhibitModelFiles archiveId={v.archiveId} exhibitId={v.id} purpose="texture" />
            <p>{preset ? '按当前参考图的主色为展示模型应用预置材质。' : '采用当前外观参考生成 2K PBR 贴图。'}</p>
            {generateButton('TEXTURE')}
          </section>
        )}
        {step === 'motion' && (
          <section>
            <h3>播放方式</h3>
            <StudioSelect
              aria-label="播放方式"
              disabled={locked}
              value={v.motion}
              options={[
                { value: 'STATIC', label: '静态陈列' },
                { value: 'TURNTABLE', label: '转台' },
                { value: 'ANIMATION', label: '模型动作', disabled: !v.animated },
              ]}
              onValueChange={(m) => run(() => save({ motion: m as ExhibitMotion }))}
            />
            {preset ? <p>将 360° 旋转写入展示模型。发布时选择「播放模型动作」即可观看。</p> :
              !v.animated && <p>当前模型可静态陈列或使用转台。角色动作生成时会检查可用的骨骼绑定。</p>}
            {promptField('MOTION')}
            {generateButton('MOTION')}
          </section>
        )}
        {step === 'scene' && (
          <section>
            <h3>展厅布景</h3>
            <p>当前使用：{v.scene?.title ?? '日光展厅'}</p>
            {promptField('SCENE')}
            {generateButton('SCENE')}
            <div className="exhibit-layouts">
              <button
                disabled={locked}
                onClick={() => {
                  onScenePreview(null);
                  setPreviewLayout(null);
                  setPreviewStage('daylight');
                }}
              >
                预览日光展厅
              </button>
              {layouts.map((s) => (
                <button
                  key={s.id}
                  disabled={locked}
                  onClick={() => {
                    onScenePreview(s.scene!);
                    setPreviewLayout(s.scene!);
                    setPreviewStage(s.id);
                  }}
                >
                  预览 · {s.scene!.title}
                </button>
              ))}
            </div>
            {!!scenes.error && <Notice>场景读取失败。<button onClick={scenes.reload}>重试</button></Notice>}
            {scenes.loading && !scenes.data && <p role="status">正在读取场景草案…</p>}
            {scenes.data && scenes.data.total > scenes.data.size && <div role="group" aria-label="场景草案分页"><Pagination page={scenePage} size={scenes.data.size} total={scenes.data.total} change={setScenePage}/></div>}
            {previewStage && (
              <button
                className="live-btn secondary"
                disabled={locked}
                onClick={() =>
                  run(() => save({ scene: previewLayout }))
                }
              >
                使用预览中的场景
              </button>
            )}
          </section>
        )}
        {!!stages.error && (
          <Notice>
            任务状态更新中断。{apiMessage(stages.error)} <button onClick={stages.reload}>立即刷新状态</button>
          </Notice>
        )}
        {records.loading && !records.data && <p role="status">正在读取制作记录…</p>}
        {!!records.error && <Notice>制作记录读取失败。<button onClick={records.reload}>重试</button></Notice>}
        {!!records.data?.total && (
          <section className="exhibit-activities">
            <h3>制作记录</h3>
            {records.data.items.map((s) => (
              <div key={s.id}>
                <strong>
                  {s.preset && '预置 · '}{generationLabel(s.kind, !!s.preset)} · {stageLabel(s, preset)}
                </strong>
                <small>
                  {new Date(s.updatedAt).toLocaleString('zh-CN')}
                  {s.errorCode ? ' · ' + generationFailureMessage(s.errorCode) : ''}
                </small>
                {s.status === 'UNKNOWN' && <p>请先核对服务商记录，避免重复提交。</p>}
                {s.errorCode?.startsWith('MOTION_EXHIBIT_') && (
                  <p>{s.errorCode.endsWith('BLENDER_UNAVAILABLE')
                    ? '计算节点未安装动作处理工具，请联系管理员。'
                    : s.errorCode.endsWith('RIG_UNSUPPORTED')
                      ? '此修复模型尚无适配骨架，可改选转台或静态陈列。'
                      : '当前外观的网格与骨架不匹配，可切回原材质或使用转台。'}</p>
                )}
                {!terminal.includes(s.status) && (
                  <button disabled={busy} onClick={() => setCancel(s.id)}>
                    取消任务
                  </button>
                )}
                {modeKnown && !preset && !s.preset && s.resumable && s.revision === v.revision && stages.data?.find((item) => item.kind === s.kind)?.id !== s.id && (
                  <button
                    disabled={locked}
                    onClick={() =>
                      run(async () => {
                        await exhibitApi.resume(v, s.id);
                        stages.reload();
                      })
                    }
                  >
                    从已有回执恢复
                  </button>
                )}
                {admin && modeKnown && !preset && !s.preset && s.status === 'UNKNOWN' && ['MOTION', 'TEXTURE'].includes(s.kind) && (
                  <button
                    onClick={() => {
                      setReconcile(s.id);
                      setProviderId('');
                    }}
                  >
                    核对并关联云任务
                  </button>
                )}
              </div>
            ))}
            {records.data.total>records.data.size && <div role="group" aria-label="制作记录分页"><Pagination page={recordsPage} size={records.data.size} total={records.data.total} change={setRecordsPage}/></div>}
          </section>
        )}
        {error && (
          <Notice>
            {error}{' '}
            <button
              onClick={() => {
                onReload();
                stages.reload();
              }}
            >
              重新读取
            </button>
          </Notice>
        )}
        <button className="live-text-button" aria-expanded={history} onClick={() => setHistory(!history)}>
          <History size={14} /> 发布历史
        </button>
        {history && published.loading && !published.data && <p role="status">正在读取发布历史…</p>}
        {history && !!published.error && <Notice>发布历史读取失败。<button onClick={published.reload}>重试</button></Notice>}
        {history && published.data && (<>
          <ul className="exhibit-history">
            {published.data.versions.map((item) => (
              <li key={item.id}>
                {item.title}
                <small>
                  {item.id === catalogue.currentId
                    ? '当前展示'
                    : new Date(item.createdAt).toLocaleDateString()}
                </small>
                {item.id !== catalogue.currentId && (
                  <button disabled={busy} onClick={() => setRestore(item)}>
                    恢复
                  </button>
                )}
              </li>
            ))}
            {!published.data.total && <li>暂无发布记录</li>}
          </ul>
          {published.data.total>published.data.size && <div role="group" aria-label="发布历史分页"><Pagination page={versionPage} size={published.data.size} total={published.data.total} change={setVersionPage}/></div>}
          </>
        )}
      </div>
      <footer>
        <button
          className="live-btn secondary"
          disabled={locked || !ready}
          onClick={() =>
            run(async () => {
              if (capture.current) await upload('COVER', await capture.current());
            })
          }
        >
          保存当前封面
        </button>
        <button
          className="live-btn primary"
          disabled={locked || !ready || !!previewStage || title.trim() !== v.title}
          onClick={() => { setPublishMotion(v.motion); setConfirm('publish'); }}
        >
          发布到展厅
        </button>
      </footer>
      {confirm && (
        <Confirm
          title="发布展示版本"
          description={`将「${v.title}」发布到展厅，访客会看到当前镜头和所选播放效果。`}
          action="发布并查看效果"
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            const camera = cameraFrame.current?.();
            if (!camera) throw Error('请等待展厅镜头加载完成。');
            let target = v;
            if (publishMotion !== v.motion) {
              target = await exhibitApi.save(v, { title: v.title, scene: v.scene, motion: publishMotion });
              onSave(target);
            }
            const result = await exhibitApi.publish(target, catalogue.headRevision, camera);
            allowExit.current = true;
            onPublish(result);
            setConfirm(null);
          }}
        >
          <label className="live-field">发布后的播放方式
            <StudioSelect aria-label="发布后的播放方式" value={publishMotion}
              onValueChange={value => setPublishMotion(value as ExhibitMotion)}
              options={[
                { value: 'STATIC', label: '静态陈列' },
                { value: 'TURNTABLE', label: '转台旋转' },
                { value: 'ANIMATION', label: '播放模型动作', disabled: !v.animated },
              ]} />
          </label>
          {publishMotion === 'STATIC' && <p className="live-muted">作品会静止展示。{v.animated ? '当前模型已有动作，可选「播放模型动作」。' : '可选「转台旋转」环绕展示。'}</p>}
        </Confirm>
      )}
      {cancel && (
        <Confirm
          title="取消生成任务"
          description={records.data?.items.find(s => s.id === cancel)?.preset
            ? '将停止处理本次预置任务，保留已保存的草稿。'
            : '将停止平台后续处理。云端已经接单的任务仍可能计费。'}
          action="确认取消任务"
          onClose={() => setCancel(null)}
          onConfirm={async () => {
            await exhibitApi.cancel(v, cancel);
            stages.reload();
            onReload();
            setCancel(null);
          }}
        />
      )}
      {reconcile && modeKnown && !preset && (
        <Modal title="关联已核对的云任务" onClose={() => setReconcile('')}>
          <label className="live-field">
            供应商任务号
            <input
              inputMode="numeric"
              value={providerId}
              onChange={(e) => setProviderId(e.target.value)}
              maxLength={32}
            />
          </label>
          <button
            className="live-btn primary"
            disabled={busy || !/^\d{8,32}$/.test(providerId)}
            onClick={() =>
              run(async () => {
                await exhibitApi.reconcile(v, reconcile, providerId);
                setReconcile('');
                stages.reload();
              })
            }
          >
            保存任务号并续查
          </button>
          {error && <Notice>{error}</Notice>}
        </Modal>
      )}
      {restore && (
        <Confirm
          title="恢复展示版本"
          description={`恢复「${restore.title}」供访客查看。`}
          action="确认恢复"
          onClose={() => setRestore(null)}
          onConfirm={async () => {
            const result = await exhibitApi.restore(restore, catalogue.headRevision);
            allowExit.current = true;
            onPublish(result);
            setRestore(null);
          }}
        />
      )}
    </StudioAgentPanel>
  );
}
