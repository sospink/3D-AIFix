import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { GuidedRepair } from './useGuidedRepair';
import { guidedParameters } from './guidedRepair';
import { PlanDraftSummary } from './PlanDraftSummary';
import { label } from '../production/ui';
import { RepairParameterEvidence } from './RepairParameterEvidence';
import { TaskFailureNotice } from '../production/TaskFailureNotice';

/** Keep the next action accessible even if the region list is long. */
export function GuidedRepairAction({ flow }: { flow: GuidedRepair }) {
  const { suggestion, plan } = flow;
  if (!flow.canWrite || !suggestion) return null;
  const generating = flow.request === 'generate' || flow.planning;
  const generated = !!plan?.draft && !flow.edited && !flow.stale;
  if ((!generated && !flow.stale && !flow.planId) || generating) {
    const hasTargets = flow.selections.some(item => item.role === 'REPAIR') || suggestion.strategy === 'topology_cleanup_v1';
    return <button type="button" aria-busy={generating} disabled={flow.occupied || !flow.goal.trim() || !hasTargets}
      onClick={flow.generate} className="live-btn primary w-full">
      {flow.request === 'generate' ? '正在提交方案…' : flow.planning ? '正在生成方案…' : '生成修复方案'}
    </button>;
  }
  if (!generated || plan?.repairTaskId) return null;
  return <button type="button" disabled={flow.occupied || !guidedParameters(plan) || !['DRAFT','DRAFT_REQUIRES_REVIEW'].includes(plan?.status ?? '')}
    aria-busy={flow.request === 'execute'} onClick={flow.execute} className="live-btn primary w-full">
    {flow.request === 'execute' ? '正在提交修复…' : '确认并执行'}
  </button>;
}

export function GuidedRepairPanel({ flow, focus, onFocus, analysisReady, analysisRunning, analysisFailed, onAnalyze, onAdvanced, referenceFit }: {
  flow: GuidedRepair; focus: string; onFocus: (id: string) => void; analysisReady: boolean; analysisRunning: boolean;
  analysisFailed: boolean; onAnalyze: () => void; onAdvanced: () => void;
  referenceFit?: boolean;
}) {
  const [adjust, setAdjust] = useState(false);
  const reducedMotion = useReducedMotion();
  const { suggestion, plan } = flow;
  const active = !suggestion ? 0 : !plan?.draft || flow.edited ? 1 : 2;
  const actionable = guidedParameters(plan);
  const repairCount = flow.selections.filter(item => item.role === 'REPAIR').length;
  if (!suggestion && !flow.intent && !flow.error) return <section aria-label="快捷修复" className="flex flex-col gap-3">
    {flow.canWrite ? <button type="button" disabled={flow.loading || flow.occupied} className="live-btn primary" onClick={flow.start}>Agent 识别并补全</button> :
      <p className="text-caption text-text-muted">还没有可查看的识别记录。</p>}
    <button type="button" onClick={onAdvanced} className="self-start text-caption text-text-muted">高级工作台</button>
  </section>;
  return <section className="flex flex-col gap-3 text-[12px] text-text-secondary" aria-label="快捷修复">
    <ol className="grid grid-cols-3 gap-1.5" aria-label="修复步骤">
      {['识别区域', '生成方案', '确认执行'].map((name,i) => <li key={name} aria-current={i === active ? 'step' : undefined}
        className={`border-t-2 pt-1.5 transition-colors duration-200 ${i === active ? 'border-primary text-primary font-medium' : i < active ? 'border-success text-success' : 'border-border-subtle'}`}>{name}</li>)}
    </ol>
    {!suggestion && <p role="status">{!analysisReady ? analysisFailed ? '模型分析未完成。' : '等待模型网格分析，完成后将自动识别修复范围。' : flow.loading ? '正在识别缺损、功能开口和待核实区域…' : flow.error ? '暂时无法读取识别结果。' : '尚无已保存的区域建议。'}</p>}
    {!analysisReady && !analysisRunning && analysisFailed && flow.canWrite && <button type="button" onClick={onAnalyze} className="live-btn secondary">重试模型分析</button>}
    {suggestion && <>
      <div className="rounded-md border border-border-subtle bg-surface p-sm space-y-2">
        <h3 className="text-[14px] font-semibold text-text-primary">{referenceFit ? '右前臂 · 实扫参考' : '识别结果'}</h3>
        {!referenceFit && <p>{flow.rangeSummary}</p>}
        <details open={!referenceFit || adjust}>
        <summary className="cursor-pointer text-text-secondary">{flow.selections.length ? `待修复 ${repairCount} 处 · 保留 ${flow.selections.length - repairCount} 处` : '当前输入未发现可标记的开放边界。'}</summary>
        {referenceFit && <p className="my-2">{flow.rangeSummary}</p>}
        {suggestion.items.map((item,i) => <div key={item.boundaryLoopId} className={`flex items-start gap-2 rounded-[8px] px-2 py-1.5 -mx-1 border transition-colors duration-150 ${focus === item.boundaryLoopId ? 'border-primary/40 bg-primary-container' : 'border-transparent hover:bg-[#fcfcfc]/5'}`}>
          <button type="button" onClick={() => onFocus(item.boundaryLoopId)} aria-pressed={focus === item.boundaryLoopId}
            className={`flex-1 min-w-0 text-left transition-colors ${focus === item.boundaryLoopId ? 'text-primary' : 'text-text-primary'}`}>
            <span>{item.name || `区域 ${i + 1}`}{adjust && ` · ${item.boundaryLoopId}`}</span><small className="block text-text-muted">{flow.selections[i].role === item.role ? item.reason : flow.selections[i].role === 'OPENING' ? '已按操作员调整保留此处。' : '已按操作员调整修补此处。'}</small>
          </button>
          {adjust && flow.canWrite ? <button type="button" className="live-btn secondary" disabled={flow.occupied || !!flow.planId}
            onClick={() => flow.setRole(item.boundaryLoopId, flow.selections[i].role === 'REPAIR' ? 'OPENING' : 'REPAIR')}>{flow.selections[i].role === 'REPAIR' ? '改为保留' : '改为修复'}</button> :
            <span className="shrink-0 text-caption">{flow.selections[i].role === 'REPAIR' ? '修复' : item.decision === 'UNCERTAIN' ? '待核实 · 保留' : '保留'}</span>}
        </div>)}
        </details>
        {flow.canWrite && !flow.planId && <button type="button" onClick={() => setAdjust(v=>!v)} className="text-primary hover:underline">{adjust ? '收起调整' : '调整区域或目标'}</button>}
      </div>
      <AnimatePresence initial={false}>{adjust && !flow.planId && <motion.label initial={reducedMotion ? false : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }} transition={{ duration: reducedMotion ? 0.01 : 0.16, ease: [0.23, 1, 0.32, 1] }} className="overflow-hidden block">修复目标<textarea className="studio-prompt-input mt-1" rows={3} value={flow.goal}
        disabled={!flow.canWrite || flow.occupied} maxLength={2000} onChange={event => flow.setGoal(event.target.value)} /></motion.label>}</AnimatePresence>
      {flow.planning && <p role="status">正在读取本次方案进度，可稍后返回。</p>}
      {plan?.status === 'FAILED' && <TaskFailureNotice title="方案生成失败" code={plan.errorCode} />}
      {flow.stale && <p role="alert">工作版本的选区已修改，请重新识别。</p>}
      {plan?.draft && <div className="rounded-md border border-border-subtle bg-surface p-sm space-y-2"><h3 className="font-semibold text-text-primary">修复方案</h3>
        <p>{plan.draft.strategy === 'manual_review' ? '现有扫描不足以确定补全形状，请先核对区域或补充参考资料。' : plan.draft.strategy === 'topology_cleanup_v1' ? '清理退化面，保留有效表面与原始顶点，并检查导出的模型。' : referenceFit
          ? `按实扫参考恢复右前臂和握拳，修补试拼后选中的 ${repairCount} 处缺口，保留其余开口。执行后可对照缺臂原件检查袖口与手部。`
          : `沿已扫描表面补齐选中的 ${repairCount} 处缺口，保留其余开口。完成后可旋转模型对比补片与原始表面。`}</p>
        <details><summary className="cursor-pointer text-text-muted">查看方法与假设</summary>
          <div className="mt-2"><p className="mb-2">{label(plan.draft.strategy)}</p><PlanDraftSummary draft={plan.draft} stale={!!flow.stale} status={plan.status} /></div></details></div>}
      {plan?.draft && <RepairParameterEvidence parameters={plan.approvedParameters ?? plan.draft.parameters} approved={!!plan.approvedParameters}
        modelPlanned strategy={plan.draft.strategy} options={plan.autoRecognition?.options ?? suggestion.options} />}
      {plan?.repairTaskId && (flow.repairFailed ? <p role="alert" className="text-error">上次修复未完成。{flow.repairJob?.errorCode || flow.repairJob?.error_code} 可调整范围与目标后重新生成方案。</p> : <p role="status">{flow.repairJob?.status === 'RUNNING' ? '正在执行修复' : flow.repairJob?.status === 'QUEUED' ? '修复任务排队中' : flow.repairJob?.status === 'COMPLETED' ? '修复已完成' : flow.repairJob?.status === 'CANCEL_REQUESTED' ? '正在取消修复' : '修复任务已提交'}。打开「执行」查看记录。</p>)}
      {flow.canWrite && plan && !flow.planning && (!plan.repairTaskId || flow.repairFailed) && <button type="button" className="live-btn secondary" disabled={flow.occupied} onClick={() => {setAdjust(true); void flow.revise();}}>{plan.status === 'FAILED' || flow.repairFailed ? '重试识别与规划' : '重新调整范围'}</button>}
      {plan?.draft?.strategy === 'local_symmetry_patch_v1' && <p className="text-warning">确认后将使用测量得到的参照部件和平面进行推测补建，候选交由评审员核对形状。</p>}
      {!!plan?.draft && !actionable && <p>该方案需要人工复核或补充几何参数，请打开高级工作台。</p>}
    </>}
    {flow.error && <p role="alert" className="text-error">{flow.error}</p>}
    {(flow.error || flow.stale || (analysisReady && !suggestion && !flow.loading)) && <button type="button" className="live-btn secondary" onClick={flow.retry}>重新读取识别结果</button>}
    {!flow.canWrite && <p>当前角色可查看已保存的修复建议和方案。</p>}
    <button type="button" onClick={onAdvanced} className="self-start text-text-secondary hover:text-primary">高级工作台 · 选区、参考资料与参数 →</button>
  </section>;
}
