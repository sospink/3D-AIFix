import { apiRequest } from './client';

export interface PlanningInput {
  projectId: string;
  /** Caller reference until the persistent asset/version module is implemented. */
  assetVersionId: string;
  goal: string;
  analysisSummary: string;
}
export interface PlanningJob {
  id: string;
  status: 'QUEUED';
  evidenceSource: 'USER_PROVIDED_SUMMARY';
}
export const createPlanningJob = (input: PlanningInput) => apiRequest<PlanningJob>('/agent/plans', {
  method: 'POST', body: JSON.stringify(input),
});
export const getPlanningJob = (id: string) => apiRequest<{
  id: string; status: string; result_json: string | null; error_code: string | null;
}>('/jobs/' + encodeURIComponent(id));
export const cancelPlanningJob = (id: string) => apiRequest<void>(
  '/jobs/' + encodeURIComponent(id) + '/cancel', { method: 'POST' },
);
