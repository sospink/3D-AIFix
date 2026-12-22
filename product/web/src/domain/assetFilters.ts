import type { AssetsFilterState, AssetStatus } from '../types';

export interface AssetFilterQuery { source: 'ALL' | 'SCAN' | 'LOCAL_IMPORT'; stage: 'ALL' | AssetStatus; }
const stages: Record<string, AssetStatus> = {
  '方案待确认': 'plan_pending', '待评审': 'review_pending', '边界待确认': 'boundary_pending',
  '已归档': 'archived', '已驳回': 'rejected', '处理中': 'running',
};
export function assetFilterQuery(filters: Pick<AssetsFilterState, 'sourceFilter' | 'statusFilter'>): AssetFilterQuery {
  return {
    source: filters.sourceFilter === '真实扫描' ? 'SCAN' : filters.sourceFilter === '本地导入' ? 'LOCAL_IMPORT' : 'ALL',
    stage: stages[filters.statusFilter] ?? 'ALL',
  };
}
