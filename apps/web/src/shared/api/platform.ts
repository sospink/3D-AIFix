import { apiRequest } from './client';
export type ServiceState = 'UP' | 'DOWN' | 'NOT_CONFIGURED' | 'NOT_CONNECTED';
export interface PlatformStatus {
  api: ServiceState; database: ServiceState; storage: ServiceState; worker: ServiceState;
  mode: 'FRAMEWORK' | 'PILOT'; repairAvailable: boolean;
  harness?: ServiceState;
  presetMode?: boolean;
}
export interface ProjectRecord {
  id: string; name: string; description: string; ownerUsername: string; createdAt: string;
}
export const getPlatformStatus = (signal?: AbortSignal) => apiRequest<PlatformStatus>('/system/status', { signal });
export const getAuthSession = () => apiRequest<{ authenticated: boolean; username: string }>('/auth/session');
export const listProjects = () => apiRequest<ProjectRecord[]>('/projects');
export const createProject = (name: string, description: string) => apiRequest<ProjectRecord>('/projects', {
  method: 'POST', body: JSON.stringify({ name, description }),
});
