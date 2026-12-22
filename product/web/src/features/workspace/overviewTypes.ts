import type { AssetRecord } from '../production/types';
import type { ScreenId } from '../../types';
import type { PlatformStatus } from '../../shared/api/platform';

export type OverviewMode = 'REVIEW' | 'OPERATIONS';
export type OverviewPeriod = 7 | 30;
export type OverviewStage = 'ANALYSIS' | 'PLANNING' | 'CONFIRMATION' | 'EXECUTING' | 'REVIEW' | 'ARCHIVED' | 'READY' | 'FAILED';
export interface OverviewAsset {
  id: string;
  name: string;
  status: string;
  stage: OverviewStage;
  currentVersionId: string;
  adoptedVersionId: string | null;
  candidateVersionId: string | null;
  inputVersionId: string | null;
  updatedAt: string;
  planId: string | null;
  planStatus: string | null;
}
export interface OverviewActivity {
  id: string;
  kind: 'IMPORTED' | 'REPAIRED' | 'ADOPTED' | 'ARCHIVED' | 'EVIDENCE';
  assetId: string;
  assetName: string;
  createdAt: string;
  archiveId: string | null;
  transactionHash: string | null;
}
export interface OverviewTrendPoint { date: string; imported: number; archived: number; }
export interface OverviewStageCount { key: OverviewStage; label: string; count: number; }
export interface ProjectOverview {
  projectId: string;
  role: 'OWNER' | 'EDITOR' | 'REVIEWER' | 'VIEWER';
  viewMode: OverviewMode;
  days: OverviewPeriod;
  timezone: string;
  today: string;
  generatedAt: string;
  metrics: {
    assetTotal: number; pendingPlanTotal: number; pendingReviewTotal: number;
    archivedAssetTotal: number; archiveTotal: number; evidenceConfirmedTotal: number; processedTaskTotal: number;
  };
  trend: OverviewTrendPoint[];
  stages: OverviewStageCount[];
  assets: OverviewAsset[];
  activity: OverviewActivity[];
}
export interface OverviewBinding {
  data: ProjectOverview | null;
  mode: OverviewMode;
  loading: boolean;
  error: string;
  days: OverviewPeriod;
  onDaysChange: (days: OverviewPeriod) => void;
  onRefresh: () => void;
  projectName: string;
  readOnly: boolean;
  canImport: boolean;
  onImport: () => void;
  selectedId: string;
  onSelect: (id: string) => void;
  focus: AssetRecord | null;
  focusLoading: boolean;
  focusError: string;
  onRetryFocus: () => void;
  thumbnails: ReadonlyMap<string, AssetRecord>;
  platform: PlatformStatus | null;
  onAsset: (id: string, screen?: ScreenId) => void;
  onPage: (page: 'assets' | 'tasks' | 'archives' | 'members' | 'sources' | 'resources') => void;
}
