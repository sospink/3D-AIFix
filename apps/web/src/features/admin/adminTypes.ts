import type { PlatformStatus } from '../../shared/api/platform';

export type AdminPanel = 'resources' | 'models' | 'system' | 'monitoring' | 'attention' | 'audit';
export type ResourceTab = 'compute' | 'storage' | 'api';
export interface ApiJvmMemory {
  scope: 'API_JVM'; heapUsedBytes: number; heapCommittedBytes: number;
  heapMaxBytes: number | null; nonHeapUsedBytes: number;
}
export interface AdminPoint {
  date: string; cpuPercent: number | null; memoryPercent: number | null;
  storageBytes: number | null; fileCount: number | null; apiRequests: number | null;
  apiErrors: number | null; samples: number;
}
export interface AdminAttention {
  id: string; severity: 'WARNING' | 'NOTICE'; title: string; source: string;
  occurredAt: string | null; state: string; target: 'MODELS' | 'SYSTEM' | 'RESOURCES' | 'AUDIT'; resourceId: string | null;
}
export interface AdminOverview {
  days: 7 | 30; timezone: string; generatedAt: string; firstSampleAt: string | null;
  lastSampleAt: string | null; scope: 'API_HOST';
  metrics: { executionNodes: number; modelRoutes: number; enabledAccounts: number; administrators: number; attentionTotal: number };
  status: PlatformStatus;
  model: { enabled: boolean; provider: string; name: string; keyConfigured: boolean; visionEnabled: boolean };
  settings: { storageConfigured: boolean; serviceAuthConfigured: boolean; toolPolicy: string;
    maxUploadBytes: number; registeredStorageBytes: number; registeredFiles: number };
  series: AdminPoint[];
  recentSeries: AdminPoint[];
  nodes: { id: string; capabilities: string[]; lastSeen: string }[];
  attention: AdminAttention[];
  jvmMemory?: ApiJvmMemory;
}
