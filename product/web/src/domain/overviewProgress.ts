import type { AssetRecord, Job } from '../features/production/types';
import type { OverviewAsset } from '../features/workspace/overviewTypes';
import { overviewGeometry } from './overviewGeometry';

export interface OverviewAgentStep {
  id: string;
  name: string;
  note: string;
  state: 'COMPLETE' | 'ACTIVE' | 'PENDING' | 'FAILED';
  completedAt?: string;
}
const newest = <T>(rows: T[], time: (row: T) => string | undefined) =>
  [...rows].sort((a, b) => (time(b) ?? '').localeCompare(time(a) ?? ''))[0];
const type = (task: Job) => task.type ?? task.taskType ?? task.task_type;

/** Status and time come from the selected input's persisted jobs, plan and decision. */
export function overviewAgentSteps(asset: OverviewAsset, record: AssetRecord | null): OverviewAgentStep[] {
  if (record?.id !== asset.id) record = null;
  const geometry = overviewGeometry(record);
  const input = geometry.input;
  const tasks = record?.tasks ?? [];
  const analysisTask = input?.taskId ? tasks.find(task => task.id === input.taskId) : newest(tasks.filter(task => type(task) === 'ANALYZE_MODEL' &&
    !!input && [input.id, input.kind === 'CANONICAL' ? input.sourceVersionId : undefined].includes(task.inputVersionId)),
  task => task.createdAt);
  const plans = (record?.plans ?? []).filter(value => value.assetVersionId === input?.id && !!value.draft);
  const repairTask = geometry.candidate?.taskId ? tasks.find(task => task.id === geometry.candidate?.taskId) : undefined;
  const plan = repairTask?.planId ? plans.find(value => value.id === repairTask.planId)
    : newest(plans.filter(value => !geometry.candidate?.createdAt || (value.createdAt ?? '') <= geometry.candidate.createdAt),
      value => value.createdAt);
  const planTask = plan?.taskId ? tasks.find(task => task.id === plan.taskId) : undefined;
  const decision = newest((record?.decisions ?? []).filter(value => value.candidateVersionId === geometry.candidate?.id),
    value => value.createdAt);
  const analysisDone = !!geometry.analysis;
  const planningDone = !!plan?.draft;
  const reviewDone = !!decision;
  const reviewActive = asset.stage === 'REVIEW';
  return [
    {
      id: 'analysis', name: '网格分析',
      state: analysisDone ? 'COMPLETE' : analysisTask?.status === 'FAILED' ? 'FAILED' : asset.stage === 'ANALYSIS' ? 'ACTIVE' : 'PENDING',
      completedAt: analysisDone && analysisTask?.status === 'COMPLETED' ? analysisTask.updatedAt : undefined,
      note: geometry.analysis ? `拓扑检查 · ${geometry.analysis.boundaryLoops.length} 处输入边界` : '等待网格读取与拓扑检查',
    },
    {
      id: 'planning', name: '方案规划',
      state: planningDone ? 'COMPLETE' : asset.stage === 'PLANNING' ? 'ACTIVE' : 'PENDING',
      completedAt: planningDone && planTask?.status === 'COMPLETED' ? planTask.updatedAt : undefined,
      note: plan?.draft ? `修复方案草案 · 拟生成 ${plan.draft.candidateCount} 个候选` : '等待生成修复方案',
    },
    {
      id: 'decision',
      name: reviewDone || reviewActive ? '候选评审' : asset.stage === 'EXECUTING' ? '修复执行' : '等待确认',
      state: reviewDone ? 'COMPLETE' : ['CONFIRMATION', 'EXECUTING', 'REVIEW'].includes(asset.stage) ? 'ACTIVE' : 'PENDING',
      completedAt: decision?.createdAt,
      note: decision ? decision.decision === 'ADOPT' ? '已人工采用修复候选' : '当前候选未采用' :
        reviewActive ? '待人工选择并采用修复候选' : asset.stage === 'EXECUTING' ? '方案已确认，正在执行修复' : '待人工确认并执行修复方案',
    },
  ];
}
