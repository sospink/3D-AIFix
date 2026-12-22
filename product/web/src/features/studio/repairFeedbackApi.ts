import { apiRequest } from '../../shared/api/client';

export const repairFeedbackApi = {
  create: (assetId: string, input: { requestId: string; parentTaskId: string; goal: string }) =>
    apiRequest<{ id: string; planId: string; taskId: string; status: string }>(
      `/assets/${encodeURIComponent(assetId)}/repair-feedback`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }),
};
