import { apiRequest } from '../../shared/api/client';
import type { PageResult, ProjectRole } from '../production/types';

export interface ProjectGrant { projectId: string; role: ProjectRole; }
export interface GrantOption { projectId: string; projectName: string; role: ProjectRole | null; }
export interface Person {
  username: string; displayName: string; role: 'ADMIN' | 'MEMBER' | null; enabled: boolean;
  assignments: (ProjectGrant & { projectName: string })[];
  assignmentCount?: number;
}
export interface ProvisionUser {
  username: string; displayName: string; password: string; role: 'ADMIN' | 'MEMBER';
  enabled: boolean; assignments: ProjectGrant[];
}
export interface PersonnelFilter { q: string; projectId: string; role: string; enabled: string; page: number; }
export const personnelApi = {
  options(username: string, q: string, assigned: boolean, page: number) {
    const query = new URLSearchParams({ q, assigned: String(assigned), page: String(page), size: '8' });
    return apiRequest<PageResult<GrantOption>>(`/personnel/${encodeURIComponent(username)}/projects?${query}`);
  },
  changeGrants(username: string, changes: { projectId: string; base: ProjectGrant[]; assignments: ProjectGrant[] }[]) {
    return apiRequest<void>(`/personnel/${encodeURIComponent(username)}/project-changes`,
      { method: 'PUT', body: JSON.stringify({ changes }) });
  },
  list(filter: PersonnelFilter, signal: AbortSignal) {
    const params = new URLSearchParams({ q: filter.q, page: String(filter.page), size: '20' });
    for (const name of ['projectId', 'role', 'enabled'] as const) if (filter[name]) params.set(name, filter[name]);
    return apiRequest<PageResult<Person>>(`/personnel?${params}`, { signal });
  },
  create(input: ProvisionUser) {
    return apiRequest<void>('/personnel', { method: 'POST', body: JSON.stringify(input) });
  },
  grants(username: string, base: ProjectGrant[], assignments: ProjectGrant[], projectId?: string) {
    return apiRequest<void>(`/personnel/${encodeURIComponent(username)}/projects`, {
      method: 'PUT', body: JSON.stringify({ base, assignments, ...(projectId ? { projectId } : {}) }),
    });
  },
};
