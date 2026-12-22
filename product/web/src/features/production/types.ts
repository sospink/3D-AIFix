import type { RepairContextSnapshot } from '../studio/contextTypes';
export type GlobalRole = 'ADMIN' | 'MEMBER';
export type ProjectRole = 'OWNER' | 'EDITOR' | 'REVIEWER' | 'VIEWER';
export type PageName = 'workspace' | 'assets' | 'tasks' | 'archives' | 'evidence' | 'projects' | 'members' | 'users' | 'account' | 'audit' | 'resources' | 'sources' | 'import' | 'studio' | 'analysis' | 'harness' | 'templates';
export interface AgentConsoleEntry { entryUrl: string; readOnly: true; scope: 'GLOBAL_ADMIN_DIAGNOSTICS'; }
export interface AgentConsoleStatus extends AgentConsoleEntry { enabled: boolean; available: boolean; requiresRole: 'ADMIN'; reason?: string; }
export interface Session { authenticated: boolean; username: string; displayName: string; role: GlobalRole; }
export interface PageResult<T> { items: T[]; total: number; page: number; size: number; }
export interface UserRecord { username: string; displayName: string; role: GlobalRole; enabled: boolean; createdAt?: string; }
export interface Project { id: string; name: string; description: string; ownerUsername: string; currentRole: ProjectRole; createdAt?: string;
  status: 'ACTIVE' | 'ARCHIVED'; revision: number; archivedBy?: string; archivedAt?: string; archiveReason?: string; }
export interface RepairTemplateInput { name: string; description: string; goal: string; constraints: string; enabled: boolean; }
export interface RepairTemplate extends RepairTemplateInput {
  id: string; projectId: string; revision: number; deleted: boolean;
  createdBy?: string; createdAt?: string; updatedBy?: string; updatedAt?: string;
}
export interface RepairTemplateSnapshot extends Omit<RepairTemplate, 'deleted'> { source: 'PROJECT_TEMPLATE'; }
export interface AppliedTemplate { id: string; revision: number; name: string; }
export interface Member { username: string; displayName?: string; role: ProjectRole; }
export interface ModelFile { id: string; role: string; name: string; format: string; byteSize: number; sha256: string; contentUrl: string; }
export interface MeasuredDistribution { min: number | null; p05: number | null; median: number | null; p95: number | null; max: number | null; mean: number | null; }
export interface MeshDiagnostic { code: string; severity: 'INFO' | 'WARNING' | 'ERROR'; count: number; message: string; blocksAutomaticRepair: boolean; }
export interface BoundaryLoop { id: string; vertexIndices: number[]; points: number[][]; center: number[]; perimeterMm: number; edgeCount: number; planarityResidualMm: number;
  sampling?: { edgeCount: number; edgeLengthMm: MeasuredDistribution; }; }
export interface MeshAnalysis {
  multiBoundaryPatch?: { eligible: boolean; boundaryLoopIds: string[] };
  topologyCleanup?: { eligible: boolean };
  preprocessing?: {
    requested: true; applied: boolean; geometryChanged: boolean;
    before: { topology: { vertices: number; faces: number } };
    after: { topology: { vertices: number; faces: number } };
    removedFaceCount: number; removedVertexCount: number;
    maxRetainedVertexDisplacementMm: number; rmsRetainedVertexDisplacementMm: number;
    operations: { operation: string; requestedTargetFaces?: number; targetReached?: boolean; removedFaceCount?: number; restriction?: string;
      actualMaxDisplacementMm?: number; maxDisplacementMm?: number; rotationDegrees?: number[] }[];
    measurementScope: 'DERIVED_MESH_CHANGE_NOT_SCAN_ACCURACY'; sourceFileModified: false;
    scanAccuracyEvaluated: false; noiseRemovalVerified: false;
  };
  kind: 'MESH_ANALYSIS'; schemaVersion: number; assetVersionId: string; units: 'mm'; upAxis: 'Y';
  bounds: { min: number[]; max: number[]; center: number[]; dimensions: number[] };
  vertexCount: number; faceCount: number; boundaryEdgeCount: number; nonManifoldEdgeCount: number;
  degenerateFaceCount: number; connectedComponents: number; watertight: boolean;
  consistentWinding: boolean; boundaryLoops: BoundaryLoop[]; repairable: boolean;
  warnings: string[]; supportedStrategies: string[];
  automaticRepairBlockers?: string[]; diagnostics?: MeshDiagnostic[];
  inputQuality?: { referencedVertexCount: number; unusedVertexCount: number; duplicateFaceCount: number;
    sameWindingDuplicateFaceCount: number; opposedWindingDuplicateFaceGroupCount: number;
    edgeLengthMm: MeasuredDistribution; triangleAreaMm2: MeasuredDistribution;
    scanAccuracyEvaluated: false; scanNoiseEvaluated: false; };
  source?: { format?: string; ignoredPlyProperties?: string[]; plyEncoding?: string; quadsTriangulated?: number;
    texturesPreserved?: boolean; geometryOnly?: boolean; };
}
export interface QualityReport {
  fit?: { donorProvenance?: { selection: { centerMm: number[]; radiusMm: number };
    selectionHitFaceCount: number; selectedClippedFaceCount: number; selectedReflectedGeometrySha256: string } };
  strategy?: string;
  multiBoundaryPatch?: { checksPassed: boolean; removedDegenerateFaceCount: number; retainedFacesPreserved: boolean; allVerticesPreserved: boolean; closedBoundaryLoopIds: string[]; preservedOpeningIds?: string[];
    perLoop?: { boundaryLoopId: string; addedFaces: number }[] };
  topologyCleanup?: {
    removedFaceCount: number; retainedFacesPreserved: boolean;
    allVerticesPreserved: boolean; checksPassed: boolean;
  };
  reconstructionMode?: 'RESEARCH_HYPOTHESIS';
  kind: 'MESH_QUALITY'; before: Partial<MeshAnalysis>; after: Partial<MeshAnalysis>;
  observedVerticesMaxDeltaMm: number; observedFacesPreserved: boolean; patchFaceCount: number;
  checks: { id: string; status: 'PASS' | 'FAIL' | 'NOT_EVALUATED' | 'INCOMPLETE' | 'EVALUATED'; value?: number | string | boolean; message: string }[];
  hasGroundTruth: boolean; shapeAccuracy: 'NOT_EVALUATED' | 'EVALUATED'; requiresHumanReview: true;
  independentGeometry?: {
    selfIntersection?: { status: 'FAIL' | 'PASS' | 'INCOMPLETE' | 'NOT_EVALUATED'; testedPairCount?: number; intersectionCount?: number; allEligiblePairsChecked?: boolean; reasonCode?: string };
    wallThickness?: { status: 'EVALUATED' | 'INCOMPLETE' | 'NOT_EVALUATED'; sampleCount?: number; validCount?: number; distanceMm?: MeasuredDistribution | null; minimumRequiredMm?: number | null; reasonCode?: string;
      belowThresholdCount?: number; assessment?: 'NO_SPECIFIED_THRESHOLD' | 'SAMPLES_BELOW_THRESHOLD' | 'NO_SAMPLED_VALUE_BELOW_THRESHOLD' };
    shapeAccuracy?: { status: 'EVALUATED' | 'NOT_EVALUATED'; samplesPerDirection?: number; worstP95Mm?: number | null; reasonCode?: string };
  };
  checksPassed?: boolean;
  localPatchQuality?: {
    seam?: { status: string; normalAngleDegrees: MeasuredDistribution; reviewRecommended: boolean };
    perLoop?: { boundaryLoopId: string; seam?: { normalAngleDegrees: MeasuredDistribution; reviewRecommended: boolean } }[];
    localIntersection: { status: 'PASS' | 'FAIL' | 'INCOMPLETE' | 'NOT_EVALUATED'; testedPairCount: number; intersectionCount: number };
    sampledClearance?: { status: string; distanceMm?: MeasuredDistribution; sampleCount?: number };
  };
  appearance?: {
    texturesPreserved: boolean;
    patchAppearance: 'INFERRED_NOT_CAPTURED' | 'GEOMETRY_HIGHLIGHT_ONLY';
    originalAppearanceAccuracy?: 'NOT_EVALUATED';
    note?: string;
  };
}
export interface AssetVersion {
  id: string; kind: 'SOURCE' | 'CANONICAL' | 'CANDIDATE'; sourceVersionId?: string;
  presetStage?: 'STAGING' | 'JOINED' | null;
  presetSourceVersionId?: string | null;
  taskId?: string;
  sourceUnits?: 'mm' | 'cm' | 'm'; sourceUpAxis?: 'Y' | 'Z';
  status: string; files: ModelFile[]; analysis?: MeshAnalysis | null; quality?: QualityReport | null;
  createdAt?: string; decision?: string;
}
export interface PlanDraft {
  assetVersionId: string; strategy: string; assumptions: string[];
  requiresHumanConfirmation: true; usesGPU: boolean; candidateCount: number; rationale: string;
  parameters?: Record<string, unknown>; boundaryLoopId?: string;
}
export interface RepairPlan {
  autoRecognition?: { options?: import('../studio/parameterEvidence').RepairOption[] };
  id: string; assetId: string; assetVersionId: string; status: string; goal?: string;
  draft?: PlanDraft | null; taskId?: string; createdAt?: string; model?: string;
  parameters?: Record<string, unknown>;
  approvedParameters?: Record<string, unknown> | null;
  repairTaskId?: string; taskStatus?: string; errorCode?: string;
  contextRevision?: number; contextSnapshot?: RepairContextSnapshot;
  feedbackParentTaskId?: string; feedbackRound?: number;
  templateSnapshot?: RepairTemplateSnapshot | null;
}
export interface Job {
  repairStage?: string | null;
  repairedLoops?: number | null;
  repairLoopTotal?: number | null;
  id: string; type?: string; taskType?: string; status: string; assetId?: string;
  assetName?: string; projectId?: string; inputVersionId?: string; planId?: string;
  createdAt?: string; updatedAt?: string; errorCode?: string | null; result?: Record<string, unknown> | null;
  resultJson?: string | null; result_json?: string | null; task_type?: string; created_at?: string;
  error_code?: string | null;
  templateSnapshot?: RepairTemplateSnapshot | null;
}
export interface Decision { id?: string; candidateVersionId: string; decision: 'ADOPT' | 'REJECT'; note: string; username?: string; createdAt?: string; }
export interface AssetRecord {
  id: string; projectId: string; name: string; status: string; units: 'mm' | 'cm' | 'm';
  upAxis: 'Y' | 'Z'; currentVersionId: string; sourceType?: string; createdAt?: string;
  versions?: AssetVersion[]; plans?: RepairPlan[]; tasks?: Job[]; decisions?: Decision[];
  summary?: {
    stage: import('../../types').AssetStatus;
    dimensionsMm: number[] | null;
    analysisVersionId: string | null;
    previewVersionId: string | null;
    previewVersionKind: AssetVersion['kind'] | null;
    previewFile: ModelFile | null;
    latestPlan: { id: string; status: string; strategy: string | null } | null;
  };
}
export interface ArchiveRecord { previewFileId?: string; id: string; projectId: string; assetId: string; assetName?: string; candidateVersionId?: string; versionId?: string; createdAt: string; adoptedBy?: string; createdBy?: string; manifest?: Record<string, unknown>; evidenceStatus?: import('../../domain/archiveEvidence').EvidenceStatus; }
export interface ArchiveEvidence {
  archiveId: string; status: import('../../domain/archiveEvidence').EvidenceStatus; enabled: boolean; canRetry: boolean;
  evidenceHash?: string; sourceHash?: string; resultHash?: string; archiveKey?: string; assetKey?: string;
  chainId?: number | string; groupId?: number | string; contractAddress?: string; recorder?: string;
  transactionHash?: string; blockNumber?: number | string; recordedAt?: string; verifiedAt?: string;
  attempts?: number; nextAttemptAt?: string; errorCode?: string; errorMessage?: string;
}
export interface ArchiveEvidenceVerification {
  chainStatus: 'MATCH' | 'NOT_FOUND' | 'MISMATCH' | 'UNAVAILABLE';
  filesStatus: 'MATCH' | 'MISMATCH' | 'UNAVAILABLE' | 'FORBIDDEN';
  checkedFiles?: number; message: string; checkedAt: string;
}
export interface ArchiveExportInfo { archiveId: string; fileCount: number; totalBytes: number; maxBytes: number; maxFiles: number; includesReferenceImages: boolean; snapshotOnly: true; format: 'zip'; requiredCategories?: import('../../domain/downloadPolicy').DownloadCategory[]; }
export interface AuditRecord { id: string; actor: string; actionName: string; resourceId: string; createdAt: string; projectId?: string; }
export interface Route { consoleMode?: import('../agent/consoleEntry').ConsoleMode; page: PageName; projectId: string; assetId: string; studioView?: 'compare'; exhibitEdit?: boolean; archiveId?: string; taskId?: string; adminPanel?: import('../admin/adminTypes').AdminPanel; }
