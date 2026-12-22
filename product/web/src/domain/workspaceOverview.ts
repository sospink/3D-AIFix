import type { GlobalRole, ProjectRole } from '../features/production/types';
import type { OverviewAsset, OverviewMode, OverviewStage } from '../features/workspace/overviewTypes';

export function initialOverviewMode(globalRole: GlobalRole, projectRole: ProjectRole): OverviewMode {
  return globalRole !== 'ADMIN' && projectRole === 'REVIEWER' ? 'REVIEW' : 'OPERATIONS';
}
export const overviewStageLabels: Record<OverviewStage, string> = {
  ANALYSIS: '网格分析', PLANNING: '方案规划', CONFIRMATION: '方案待确认', EXECUTING: '修复执行',
  REVIEW: '候选待评审', ARCHIVED: '已归档', READY: '待制定方案', FAILED: '需要处理',
};
export function overviewAction(asset: OverviewAsset, readOnly = false) {
  if (readOnly) return asset.stage === 'ARCHIVED' ? '查看归档模型' : '查看模型';
  if (asset.stage === 'REVIEW') return '查看对比';
  if (asset.stage === 'CONFIRMATION') return '查看方案';
  if (asset.stage === 'ARCHIVED') return '查看归档模型';
  if (asset.stage === 'FAILED') return '检查原因';
  if (['ANALYSIS', 'PLANNING', 'EXECUTING'].includes(asset.stage)) return '查看进度';
  return '打开工作台';
}
export function overviewSelection(selectedId: string, assets: readonly OverviewAsset[]) {
  return assets.find(asset => asset.id === selectedId)?.id ?? assets[0]?.id ?? '';
}
export function overviewDate(value: string, includeDate = false) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '时间未记录';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    ...(includeDate ? { month: '2-digit', day: '2-digit' } : {}),
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(date);
}
