import { apiRequest } from '../../shared/api/client';
import type { ArchiveEvidence } from '../production/types';

export interface ReceiptRecord {
  archiveId: string;
  projectId: string;
  assetName: string;
  transactionHash: string;
  blockNumber: string | number | null;
  confirmedAt: string | null;
  status: string;
}
export interface EvidenceOverview {
  stats: { total: number; confirmed: number; todayConfirmed: number; pending: number; failed: number };
  chain: {
    chainId: string | number | null;
    groupId: string | number | null;
    height: number | string | null;
    status: string;
  };
  recent: ReceiptRecord[];
}
export interface EvidenceTransaction {
  record: ReceiptRecord & {
    assetId: string;
    versionId: string;
    projectName: string;
    createdAt: string;
    previewFileId: string | null;
    coverUrl: string | null;
  };
  evidence: ArchiveEvidence;
  receipt: Record<string, unknown> | null;
  receiptStatus: 'AVAILABLE' | 'UNAVAILABLE' | 'DISABLED' | 'MISMATCH';
}
export const evidenceCenterApi = {
  overview: (signal: AbortSignal) => apiRequest<EvidenceOverview>('/evidence-center/overview', { signal }),
  find: (hash: string, signal: AbortSignal) =>
    apiRequest<EvidenceTransaction>(`/evidence-center/transactions/${encodeURIComponent(hash)}`, { signal }),
};
