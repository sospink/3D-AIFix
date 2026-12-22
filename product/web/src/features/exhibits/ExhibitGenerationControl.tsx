import { useEffect, useState } from 'react';
import { Check, CircleAlert, Cloud, Layers3, LoaderCircle } from 'lucide-react';
import type { ExhibitStage, StageKind } from './types';

export const generationLabels: Record<StageKind, string> = {
  REFERENCE: '外观参考', TEXTURE: '全身材质', MOTION: '角色动作', SCENE: '场景布局',
};
export const stageLabels: Record<string, string> = {
  QUEUED: '已排队', CHECKING: '正在检查骨骼与网格适配', PREPARING: '准备输入文件',
  SUBMITTING: '正在调用云端模型', POLLING: '云端正在生成', TRANSFERRING: '正在转存产物',
  MERGING: '正在合并动作', UNKNOWN: '待人工对账', SUCCEEDED: '已完成', FAILED: '生成失败', CANCELLED: '已取消',
  REQUESTING: '正在提交任务', UNCONFIRMED: '未收到平台回执',
};
const billing: Record<StageKind, string> = {
  REFERENCE: '发送参考图和外观描述', TEXTURE: '发送当前模型和参考图',
  MOTION: '通过骨骼检查后发送动作描述', SCENE: '发送场景描述',
};
export const terminal = ['SUCCEEDED', 'FAILED', 'CANCELLED'];
const presetStatuses: Record<string, string> = {
  CHECKING: '检查展示模型', PREPARING: '读取预置素材', SUBMITTING: '应用预置素材',
  POLLING: '正在处理', TRANSFERRING: '保存展示文件', MERGING: '写入展示动作',
};
export function stageLabel(stage: ExhibitStage, preset: boolean) {
  if (preset !== !!stage.preset && !terminal.includes(stage.status)) return preset ? '云任务已暂停' : '预置任务已暂停';
  return (stage.preset && presetStatuses[stage.status]) || stageLabels[stage.status] || stage.status;
}
export function generationLabel(kind: StageKind, preset: boolean) {
  return preset && kind === 'MOTION' ? '展示动作' : generationLabels[kind];
}
export function generationFailureMessage(code?: string) {
  if (code === 'PRESET_RENDER_FAILED')
    return '未能应用预置素材。请检查参考图与模型，制作展示动作时请先选用静态材质。';
  if (code === 'TEXTURE_GEOMETRY_MISMATCH')
    return '贴图结果与修复原件的网格不一致。草稿已保留生成前的模型。';
  if (code === 'TEXTURE_GEOMETRY_UNSUPPORTED')
    return '当前无法核验这份模型的几何完整性。请检查模型格式后再生成材质。';
  if (code === 'TEXTURE_SOURCE_CHANGED')
    return '当前修复原件与提交材质任务时的文件不一致。请重新打开草稿核对原件。';
  return code || '平台未收到失败原因。';
}
export interface GenerationSubmission {
  kind: StageKind;
  preset?: boolean;
  started: number;
  requestKey: string;
  revision: number;
  prompt: string;
  referenceFileId?: string;
  uncertain: boolean;
}

export function ExhibitGenerationControl({ kind, disabled, stage, submission, rejection, onGenerate, onResume, preset = false }: {
  kind: StageKind;
  preset?: boolean;
  disabled: boolean;
  stage?: ExhibitStage;
  submission?: GenerationSubmission;
  rejection?: string;
  onGenerate: () => void;
  onResume?: () => void;
}) {
  const status = submission ? (submission.uncertain ? 'UNCONFIRMED' : 'REQUESTING') : stage?.status;
  const started = submission?.started ?? Date.parse(stage?.createdAt ?? '');
  const paused = stage && preset !== !!stage.preset && !submission && !terminal.includes(stage.status);
  const active = !!status && !paused && !terminal.includes(status) && !['UNKNOWN', 'UNCONFIRMED'].includes(status);
  const statusText = stage && !submission ? stageLabel(stage, preset) : status && (stageLabels[status] ?? status);
  const label = generationLabel(kind, preset);
  const StartIcon = preset ? Layers3 : Cloud;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [active, started]);
  const end = active || submission ? now : Date.parse(stage?.updatedAt ?? '');
  const secs = Math.max(0, Math.floor((end - started) / 1000));
  const elapsed = secs < 60 ? `${secs} 秒` : `${Math.floor(secs / 60)} 分 ${secs % 60} 秒`;
  const Icon = active ? LoaderCircle : status === 'SUCCEEDED' ? Check : CircleAlert;
  return (
    <div className="workshop-generation" aria-label={`${label}任务`}>
      <button className="live-btn secondary workshop-generate" aria-busy={active} disabled={disabled || active} onClick={onGenerate}>
        {active ? <LoaderCircle size={15} className="live-spin" /> : <StartIcon size={15} />}
        {active && status ? `${label} · ${statusText}` : submission?.uncertain ? '核对并重试原请求' : `生成${label}`}
      </button>
      {!preset && <small>{billing[kind]}，云端调用可能计费。</small>}
      {rejection && <p className="workshop-request-error" role="alert">{rejection}</p>}
      {status && <div className="workshop-stage-feedback" data-state={status}>
        <div className="workshop-stage-line">
          <strong role="status"><Icon size={14} className={active ? 'live-spin' : ''} />{stage?.preset && !submission && '预置 · '}{statusText}</strong>
          {Number.isFinite(secs) && <time aria-label="任务耗时">{elapsed}</time>}
        </div>
        {status === 'UNCONFIRMED' && <p>正在查询任务记录。重试将沿用同一个请求编号。</p>}
        {!paused && status === 'UNKNOWN' && <p>服务商接单情况待核实，请联系管理员核对。</p>}
        {status === 'FAILED' && <p>{generationFailureMessage(stage?.errorCode)}</p>}
        {onResume && <button className="live-text-button" onClick={onResume}>从已有回执恢复</button>}
      </div>}
    </div>
  );
}
