import { useState } from 'react';
import { apiRequest } from '../../shared/api/client';
import { ErrorState, Pagination, Pending, useRemote } from '../production/ui';
import type { AssetRecord, AssetVersion, Job, PageResult } from '../production/types';

export type VersionSummary = Pick<AssetVersion, 'id' | 'kind' | 'status' | 'createdAt' | 'sourceVersionId' |
  'presetStage' | 'presetSourceVersionId'>;
const studio = (asset: string) => `/assets/${encodeURIComponent(asset)}/studio`;
export const studioSnapshot = (asset: string, selected = '', task = '') =>
  apiRequest<AssetRecord>(`${studio(asset)}?${new URLSearchParams({ selected, task })}`);

export function useStudioHistory<T extends VersionSummary | Job>(asset: string, kind: 'versions' | 'candidates' | 'tasks' | 'files', revision: string, exclude = '') {
  const scope = `${asset}/${kind}/${exclude}`;
  const [position, setPosition] = useState({ scope, page: 1 });
  const page = position.scope === scope ? position.page : 1;
  const size = 8;
  const result = useRemote(`${scope}/${page}/${revision}`, () => apiRequest<PageResult<T>>(
    `${studio(asset)}/history/${kind}?${new URLSearchParams({ exclude, page: String(page), size: String(size) })}`));
  const controls = result.error ? <ErrorState error={result.error} retry={result.reload} />
    : !result.data ? <Pending label="正在读取记录" />
    : result.data.total > size || page > 1 ? <Pagination page={page} size={size} total={result.data.total} change={next => setPosition({ scope, page: next })} /> : null;
  return { items: result.data?.items ?? [], total: result.data?.total, controls };
}
