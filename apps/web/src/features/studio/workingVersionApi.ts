import { apiRequest } from '../../shared/api/client';
import type { WorkingVersionCreated, WorkingVersionRequest } from './workingVersionTypes';

export const workingVersionApi = {
  create: (assetId: string, input: WorkingVersionRequest) => apiRequest<WorkingVersionCreated>(
    `/assets/${encodeURIComponent(assetId)}/working-versions`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }),
};
