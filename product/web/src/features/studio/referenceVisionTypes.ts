import type { RepairContextBundle, RepairReference } from './contextTypes';
import type { VisualObservations } from './referenceVision';
export interface ReferenceVisionCapability {
  enabled: boolean; available: boolean; provider: string; model: string; proxyImageSupported: boolean; reason: string;
  maxImageEdge: number; maxThumbnailBytes: number; maxManualNoteChars: number;
}
export interface ReferenceVisionRequest {
  id: string; projectId: string; assetId: string; assetVersionId: string; referenceId: string; taskId: string;
  idempotencyKey: string; sourceSha256: string; contextRevision: number; provider: string; model: string;
  requestedBy: string; consentAt: string; createdAt: string;
  status: 'QUEUED' | 'RUNNING' | 'CANCEL_REQUESTED' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  errorCode: string | null;
  normalization: null | { sha256: string; width: number; height: number; byteSize: number; mimeType: 'image/jpeg'; alphaBackground: 'WHITE'; metadataStripped: true; exifOrientationApplied: false };
  result: VisualObservations | null; applicable: boolean; appliedReferenceId: string | null;
  appliedBy: string | null; appliedAt: string | null; appliedDescription: string | null; appliedContextRevision: number | null;
}
export interface ReferenceVisionApplied { request: ReferenceVisionRequest; context: RepairContextBundle; referenceId: string; }
export interface ReferenceVisionBinding {
  projectId: string; assetId: string; versionId: string; username: string; revision: number;
  references: RepairReference[]; canRequest: boolean; canApply: boolean; canCancel: boolean; blockedReason: string;
  onApply: (requestId: string, revision: number, description: string) => Promise<void>;
  onOpen: (referenceId: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  onTaskChange: () => void;
  onReloadContext: () => void;
}
