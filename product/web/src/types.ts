export type ScreenId =
  | 's01'
  | 's02'
  | 's04'
  | 's05-1'
  | 's05-2'
  | 's05-3'
  | 's05-4'
  | 's07'
  | 's08'
  | 's09'
  | 's10'
  | 's13'
  | 's14'
  | 's15'
  | 's17';

export type AssetStatus =
  | 'plan_pending'
  | 'review_pending'
  | 'boundary_pending'
  | 'rejected'
  | 'archived'
  | 'running';

export type BoundaryTag = 'pending_repair' | 'design_opening' | 'pending_confirm';

export type SourceType = '设计示意' | '合成验证' | '真实扫描' | '本地导入';

export interface ReferenceAttachment {
  id: string;
  title: string;
  kind: '图片参考' | '尺寸规格' | '同类模型';
  sourceNote: string;
  summary: string;
  assetPreviewId?: string;
}

export interface Asset {
  localModelId?: string;
  candidateReady?: boolean;
  planSnapshot?: string;
  candidatePlanSnapshot?: string;
  candidateInputVersion?: string;
  demoFailure?: boolean;
  id: string;
  name: string;
  displayTitle: string;
  project: string;
  sourceType: SourceType;
  device: string;
  operator: string;
  version: string;
  candidateVersion: string;
  dimensionsSummary: string;
  bbox: { x: number; y: number; z: number };
  status: AssetStatus;
  statusLabel: string;
  actionLabel: string;
  targetScreen: 's07' | 's08' | 's09' | 's10';
  damagedImageUrl: string;
  repairedImageUrl: string;
  edgeCount: number;
  faceCount: number;
  connectedComponents: number;
  nonManifoldEdges: number;
  boundaryId: string;
  boundaryTitle: string;
  boundarySubtitle: string;
  boundaryTag: BoundaryTag;
  openingId: string;
  openingTitle: string;
  openingSubtitle: string;
  regionId: string;
  regionSubtitle: string;
  methodName: string;
  planId: string;
  repairGoal: string;
  protectRetained: boolean;
  preserveOpeningAndBase: boolean;
  planRationale: string;
  planAssumption: string;
  agentSuggestion: string;
  reportId: string;
  reviewerComment: string;
  savedAt: string;
  references?: ReferenceAttachment[];
  assumptionConfirmed?: boolean;
  isArchived?: boolean;
  archivedAt?: string;
}

export interface AssetsFilterState {
  searchQuery: string;
  projectFilter: string;
  sourceFilter: string;
  statusFilter: string;
  viewMode: 'grid' | 'list';
}

export interface ImportFileItem {
  file?: File;
  id: string;
  role: '主模型' | '材质库' | '贴图';
  fileName: string;
  meta: string;
  status: 'ready' | 'missing';
}

export interface ImportWizardState {
  deferredModel?: { fileName: string; sizeBytes: number };
  packageInput?: { fileName: string; sizeBytes: number; kind: 'OBJ_ZIP' };
  parsedModel?: {
    id: string;
    fileName: string;
    bounds: { x: number; y: number; z: number };
    faceCount: number;
    vertexCount: number;
    format: 'glb' | 'obj' | 'stl' | 'ply';
  };
  unitConfirmed?: boolean;
  sourceMode: 'upload' | 'sync';
  project: string;
  sourceType: SourceType;
  device: string;
  operator: string;
  files: ImportFileItem[];
  unit: 'mm' | 'cm' | 'm';
  upAxis: 'Y-Up' | 'Z-Up';
  assetName: string;
}

export interface RunStage {
  step: number;
  title: string;
  status: 'completed' | 'running' | 'queued';
  elapsed: string;
  detail: string;
  note?: string;
}

export interface RepairRun {
  planSnapshot?: string;
  isDemo?: boolean;
  id: string;
  assetId: string;
  assetTitle: string;
  planId: string;
  inputVersion: string;
  candidateFile: string;
  executionLocation: string;
  elapsedSeconds: number;
  status: 'running' | 'completed' | 'cancelled';
  stages: RunStage[];
}

export interface ArchiveRecord {
  id: string;
  assetId: string;
  assetTitle: string;
  adoptedVersion: string;
  reportId: string;
  reviewer: string;
  decisionDate: string;
  notes: string;
  fileSize: string;
}
