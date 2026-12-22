import { apiRequest, apiBlobRequest, ApiClientError } from '../../shared/api/client';
import type { AssetFilterQuery } from '../../domain/assetFilters';
import type { UploadMetadata, UploadSession } from '../import/uploadSession';
import type { AdminOverview } from '../admin/adminTypes';
import type { ProjectOverview, OverviewPeriod } from '../workspace/overviewTypes';
import type { DownloadPolicy, DownloadRules } from '../../domain/downloadPolicy';
import type { ReferenceVisionApplied, ReferenceVisionCapability, ReferenceVisionRequest } from '../studio/referenceVisionTypes';
import type { ContextSelection, ReferenceInput, RepairContextBundle } from '../studio/contextTypes';
import type { AgentConsoleEntry, AgentConsoleStatus, AppliedTemplate, ArchiveEvidence, ArchiveEvidenceVerification, ArchiveExportInfo, ArchiveRecord, AssetRecord, AuditRecord, Job, Member, PageResult, Project, ProjectRole, RepairPlan, RepairTemplate, RepairTemplateInput, Session, UserRecord } from './types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  try { return await apiRequest<T>(path, init); }
  catch (error) {
    if (error instanceof ApiClientError && error.status === 401) window.dispatchEvent(new Event('aifix:session-expired'));
    throw error;
  }
}
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const query = (values: Record<string, string | number | boolean | undefined>) => {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => { if (value !== undefined && value !== '') params.set(key, String(value)); });
  return '?' + params.toString();
};
export const liveApi = {
  adminOverview: (days: 7 | 30, signal?: AbortSignal, nodePage = 1, attentionPage = 1) =>
    request<AdminOverview>('/system/admin/overview' + query({ days, nodePage, attentionPage }), { signal }),
  projectOverview: (projectId: string, days: OverviewPeriod, signal?: AbortSignal) =>
    request<ProjectOverview>(`/projects/${encodeURIComponent(projectId)}/overview` + query({ days }), { signal }),
  referenceVisionRequests: (assetId: string, versionId: string, referenceId: string | null, page = 1, size = 12, signal?: AbortSignal) =>
    request<PageResult<ReferenceVisionRequest>>(`/assets/${assetId}/versions/${versionId}${referenceId ? `/references/${referenceId}` : ''}/vision-requests` + query({ page, size }), { signal }),
  createReferenceVisionRequest: (assetId: string, versionId: string, referenceId: string, revision: number, idempotencyKey: string, expectedProvider: string, expectedModel: string, signal?: AbortSignal) =>
    request<ReferenceVisionRequest>(`/assets/${assetId}/versions/${versionId}/references/${referenceId}/vision-requests`, { ...json('POST', { revision, consent: true, idempotencyKey, expectedProvider, expectedModel }), signal }),
  referenceVisionRequest: (id: string, signal?: AbortSignal) => request<ReferenceVisionRequest>(`/vision-requests/${id}`, { signal }),
  applyReferenceVision: (id: string, revision: number, description: string) =>
    request<ReferenceVisionApplied>(`/vision-requests/${id}/apply`, json('POST', { revision, description })),
  downloadPolicy: (projectId: string, signal?: AbortSignal) => request<DownloadPolicy>(`/projects/${projectId}/download-policy`, { signal }),
  updateDownloadPolicy: (projectId: string, revision: number, rules: DownloadRules) =>
    request<DownloadPolicy>(`/projects/${projectId}/download-policy`, json('PUT', { revision, rules })),
  uploadSessions: (projectId: string, status = 'OPEN', page = 1, size = 12, signal?: AbortSignal) =>
    request<PageResult<UploadSession>>('/upload-sessions' + query({ projectId, status, page, size }), { signal }),
  createUploadSession: (metadata: UploadMetadata & { idempotencyKey: string }, signal?: AbortSignal) =>
    request<UploadSession>('/upload-sessions', { ...json('POST', metadata), signal }),
  uploadSession: (id: string, signal?: AbortSignal) => request<UploadSession>(`/upload-sessions/${id}`, { signal }),
  uploadChunk: (id: string, index: number, file: Blob, sha256: string, signal?: AbortSignal) => {
    const body = new FormData(); body.set('file', file, 'chunk.bin'); body.set('sha256', sha256);
    return request<UploadSession>(`/upload-sessions/${id}/chunks/${index}`, { method: 'PUT', body, signal });
  },
  completeUpload: (id: string, signal?: AbortSignal) => request<AssetRecord>(`/upload-sessions/${id}/complete`, { ...json('POST', {}), signal }),
  cancelUpload: (id: string, signal?: AbortSignal) => request<void>(`/upload-sessions/${id}`, { method: 'DELETE', signal }),
  repairContext: (assetId: string, versionId: string) => request<RepairContextBundle>(`/assets/${assetId}/versions/${versionId}/context`),
  saveRepairContext: (assetId: string, versionId: string, revision: number, selections: ContextSelection[], protectionNote: string) =>
    request<RepairContextBundle>(`/assets/${assetId}/versions/${versionId}/context`, json('PUT', { revision, selections, protectionNote })),
  addRepairReference: (assetId: string, versionId: string, revision: number, input: ReferenceInput, file?: File) => {
    const path = `/assets/${assetId}/versions/${versionId}/references`;
    if (!file) return request<RepairContextBundle>(path, json('POST', { revision, ...input }));
    const data = new FormData(); data.set('revision', String(revision)); data.set('title', input.title); data.set('description', input.description); data.set('file', file);
    return request<RepairContextBundle>(path, { method: 'POST', body: data });
  },
  updateRepairReference: (assetId: string, versionId: string, referenceId: string, revision: number, input: ReferenceInput) =>
    request<RepairContextBundle>(`/assets/${assetId}/versions/${versionId}/references/${referenceId}`, json('PATCH', { revision, title: input.title, description: input.description, dimensions: input.dimensions })),
  deleteRepairReference: (assetId: string, versionId: string, referenceId: string, revision: number) =>
    request<RepairContextBundle>(`/assets/${assetId}/versions/${versionId}/references/${referenceId}` + query({ revision }), { method: 'DELETE' }),
  agentConsoleAccess: (projectId: string, assetId?: string, signal?: AbortSignal) =>
    request<import('../agent/consoleEntry').ConsoleAccess>('/agent/console/access' + query({ projectId, assetId }), { signal }),
  agentConsoleStatus: (projectId: string, signal?: AbortSignal) => request<AgentConsoleStatus>('/agent/console/status' + query({ projectId }), { signal }),
  launchAgentConsole: (projectId: string, signal?: AbortSignal) => request<AgentConsoleEntry>('/agent/console/launch', { ...json('POST', { projectId }), signal }),
  session: () => request<Session>('/auth/session'),
  login: async (username: string, password: string) => {
    try { return await apiRequest('/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password }),
    }); } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) throw new Error('账号或密码不正确，请重新输入。');
      throw error;
    }
  },
  logout: () => request<void>('/auth/logout', json('POST')),
  password: (currentPassword: string, newPassword: string) => request<void>('/auth/password', json('POST', { currentPassword, newPassword })),
  users: (q: string, page: number, size: number, role?: string, enabled?: string) => request<PageResult<UserRecord>>('/users' + query({ q, page, size, role, enabled })),
  createUser: (body: { username: string; displayName: string; password: string; role: string }) => request<UserRecord>('/users', json('POST', body)),
  updateUser: (username: string, body: Partial<UserRecord>) => request<UserRecord>('/users/' + encodeURIComponent(username), json('PATCH', body)),
  deleteUser: (username: string) => request<void>('/users/' + encodeURIComponent(username), json('DELETE')),
  resetPassword: (username: string, password: string) => request<void>('/users/' + encodeURIComponent(username) + '/reset-password', json('POST', { password })),
  resources: () => request<{ harnessEnabled: boolean; geometryWorker: string; formats: string[]; maxUploadBytes: number; providers: Record<string, { configured: boolean; model: string }>; activePlannerProvider?: string; activePlannerModel?: string; storage: string; gpuConfigured: boolean; referenceVision?: ReferenceVisionCapability }>('/system/resources'),
  projects: (q = '', status = 'ALL') => request<Project[]>('/projects' + query({ q, status })),
  projectPage: (q: string, status: string, page: number, size: number) =>
    request<PageResult<Project>>('/projects/page' + query({ q, status, page, size })),
  projectById: (id: string) => request<Project>(`/projects/${encodeURIComponent(id)}`),
  createProject: (name: string, description: string) => request<Project>('/projects', json('POST', { name, description })),
  updateProject: (id: string, name: string, description: string) => request<Project>('/projects/' + id, json('PATCH', { name, description })),
  deleteProject: (id: string) => request<void>('/projects/' + id, json('DELETE')),
  archiveProject: (id: string, revision: number, reason: string) => request<Project>(`/projects/${id}/archive`, json('POST', { revision, reason })),
  restoreProject: (id: string, revision: number) => request<Project>(`/projects/${id}/restore`, json('POST', { revision })),
  repairTemplates: (projectId: string, q = '', enabled = '', page = 1, size = 12) =>
    request<PageResult<RepairTemplate>>(`/projects/${projectId}/repair-templates` + query({ q, enabled, page, size })),
  repairTemplate: (projectId: string, id: string) => request<RepairTemplate>(`/projects/${projectId}/repair-templates/${id}`),
  createRepairTemplate: (projectId: string, input: RepairTemplateInput) => request<RepairTemplate>(`/projects/${projectId}/repair-templates`, json('POST', input)),
  updateRepairTemplate: (projectId: string, id: string, revision: number, input: Partial<RepairTemplateInput>) =>
    request<RepairTemplate>(`/projects/${projectId}/repair-templates/${id}`, json('PATCH', { revision, ...input })),
  deleteRepairTemplate: (projectId: string, id: string, revision: number) => request<void>(`/projects/${projectId}/repair-templates/${id}` + query({ revision }), { method: 'DELETE' }),
  repairTemplateRevisions: (projectId: string, id: string, page = 1, size = 10) => request<PageResult<RepairTemplate>>(`/projects/${projectId}/repair-templates/${id}/revisions` + query({ page, size })),
  members: (id: string) => request<Member[]>('/projects/' + id + '/members'),
  putMember: (id: string, username: string, role: ProjectRole) => request<Member>('/projects/' + id + '/members/' + encodeURIComponent(username), json('PUT', { role })),
  deleteMember: (id: string, username: string) => request<void>('/projects/' + id + '/members/' + encodeURIComponent(username), json('DELETE')),
  assets: (projectId: string, q = '', page = 1, size = 20, filters?: AssetFilterQuery) => request<PageResult<AssetRecord>>('/assets' + query({ projectId, q, page, size, ...filters })),
  asset: (id: string, signal?: AbortSignal) => request<AssetRecord>('/assets/' + encodeURIComponent(id), { signal }),
  updateAsset: (id: string, name: string) => request<AssetRecord>('/assets/' + id, json('PATCH', { name })),
  deleteAsset: (id: string) => request<void>('/assets/' + id, json('DELETE')),
  uploadVersion: (id: string, data: FormData) => request('/assets/' + id + '/versions', { method: 'POST', body: data }),
  upload: (data: FormData, signal?: AbortSignal) => request<AssetRecord>('/assets', { method: 'POST', body: data, signal }),
  analyze: (id: string) => request<Job>('/assets/' + id + '/analyze', json('POST')),
  plan: (id: string, goal: string, template?: AppliedTemplate | null) => request<Job>('/assets/' + id + '/plans', json('POST', { goal, ...(template ? { templateId: template.id, templateRevision: template.revision } : {}) })),
  getPlan: (id: string) => request<RepairPlan>('/plans/' + id),
  approve: (id: string, parameters: Record<string, unknown>) => request<Job>('/plans/' + id + '/approve', json('POST', { assumptionsConfirmed: true, parameters })),
  jobs: (projectId: string, q = '', status = '', page = 1, size = 20) => request<PageResult<Job>>('/jobs' + query({ projectId, q, status, page, size })),
  job: (id: string, signal?: AbortSignal) => request<Job>('/jobs/' + encodeURIComponent(id), {signal}),
  cancel: (id: string) => request<void>('/jobs/' + id + '/cancel', json('POST')),
  decision: (assetId: string, candidateVersionId: string, decision: 'ADOPT' | 'REJECT', note: string) => request('/assets/' + assetId + '/decisions', json('POST', { candidateVersionId, decision, note })),
  archives: (projectId: string, q = '', page = 1, size = 20, status = '') => request<PageResult<ArchiveRecord>>('/archives' + query({ projectId, q, page, size, status })),
  archive: (id: string) => request<ArchiveRecord>('/archives/' + id),
  archiveEvidence: (id: string, signal?: AbortSignal) => request<ArchiveEvidence>(`/archives/${encodeURIComponent(id)}/evidence`, { signal }),
  verifyArchiveEvidence: (id: string, signal?: AbortSignal) => request<ArchiveEvidenceVerification>(`/archives/${encodeURIComponent(id)}/evidence/verify`, { ...json('POST', {}), signal }),
  retryArchiveEvidence: (id: string, signal?: AbortSignal) => request<ArchiveEvidence>(`/archives/${encodeURIComponent(id)}/evidence/retry`, { ...json('POST', {}), signal }),
  archiveExportInfo: (id: string, signal?: AbortSignal) => request<ArchiveExportInfo>(`/archives/${id}/export-info`, { signal }),
  archiveExport: async (id: string, signal?: AbortSignal) => {
    try { return await apiBlobRequest(`/archives/${id}/export`, signal); }
    catch (error) {
      if (error instanceof ApiClientError && error.status === 401) window.dispatchEvent(new Event('aifix:session-expired'));
      throw error;
    }
  },
  audit: (projectId: string, q = '', page = 1, size = 30) => request<PageResult<AuditRecord>>('/audit' + query({ projectId, q, page, size })),
};

export function apiMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 401) return '登录已失效，请重新登录。';
    if (error.status === 403) return '当前账号没有此操作权限，或安全校验已失效。';
    if (error.status === 404) return '记录不存在，或你没有访问该记录的权限。';
    if (error.status === 409) return error.message || '数据或任务状态已变化，请刷新后重试。';
    if (error.status === 413) return '模型文件超过服务端大小限制，请简化模型后重试。';
    if (error.status === 429) return '请求过于频繁，请稍后再试。';
    return error.message;
  }
  if (error instanceof Error && error.name === 'AbortError') return '操作已取消。';
  return error instanceof Error ? error.message : '连接失败，请检查网络后重试；后台任务可能仍在运行。';
}
export function contentUrl(value: string) {
  const url = new URL(value, window.location.origin);
  if (url.origin !== window.location.origin) throw new Error('文件必须通过平台授权接口读取。');
  return url.pathname + url.search;
}
export function validateNewPassword(value: string) {
  if (value.length < 6 || new TextEncoder().encode(value).length > 72) throw new Error('密码至少6位，可使用纯数字，UTF-8编码不超过72字节。');
}
