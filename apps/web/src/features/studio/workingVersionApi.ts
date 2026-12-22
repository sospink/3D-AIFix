import { apiRequest } from '../../shared/api/client';
import type { WorkingVersionCreated, WorkingVersionRequest } from './workingVersionTypes';

export interface AssemblyOptions {
  applicable: boolean;
  builtinReference?: boolean;
  fragments: { assetId: string; name: string }[];
}
const assemblyPath = (asset: string, version: string) =>
  `/assets/${encodeURIComponent(asset)}/versions/${encodeURIComponent(version)}/preset-assembly`;

export const workingVersionApi = {
  create: (assetId: string, input: WorkingVersionRequest) => apiRequest<WorkingVersionCreated>(
    `/assets/${encodeURIComponent(assetId)}/working-versions`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }),
  assemblyOptions: (asset: string, version: string) => apiRequest<AssemblyOptions>(assemblyPath(asset, version)),
  assemble: (asset: string, version: string, fragmentAssetId: string | undefined, requestId: string) =>
    apiRequest<{ taskId: string; versionId?: string }>(assemblyPath(asset, version), {
      method: 'POST', body: JSON.stringify({ fragmentAssetId, requestId }),
    }),
};
