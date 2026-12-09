import { apiRequest } from '../../shared/api/client';
import type { ExhibitCamera, ExhibitCatalogue, ExhibitStage, ExhibitVersion, StageKind } from './types';
const archive = (id: string) => `/archives/${encodeURIComponent(id)}/exhibits`;
const exhibit = (id: string) => `/exhibits/${encodeURIComponent(id)}`;
const stages = (id: string) => `/showcase-versions/${encodeURIComponent(id)}/stages`;
const write = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});
export const exhibitApi = {
  lookup: (project: string, version: string) =>
    apiRequest<{ archiveId: string | null; draftId: string | null }>(
      `/projects/${encodeURIComponent(project)}/exhibits/lookup?versionId=${encodeURIComponent(version)}`,
    ),
  catalogue: (id: string) => apiRequest<ExhibitCatalogue>(archive(id)),
  draft: (id: string) => apiRequest<ExhibitVersion>(archive(id), write('POST')),
  save: (v: ExhibitVersion, input: Pick<ExhibitVersion, 'title' | 'motion' | 'scene'>) =>
    apiRequest<ExhibitVersion>(exhibit(v.id), write('PUT', { revision: v.revision, ...input })),
  publish: (v: ExhibitVersion, headRevision: number, camera: ExhibitCamera) =>
    apiRequest<ExhibitCatalogue>(
      `${exhibit(v.id)}/publish`,
      write('POST', { revision: v.revision, headRevision, camera }),
    ),
  restore: (v: ExhibitVersion, headRevision: number) =>
    apiRequest<ExhibitCatalogue>(
      `${exhibit(v.id)}/restore`,
      write('POST', { revision: v.revision, headRevision }),
    ),
  upload: (v: ExhibitVersion, kind: 'REFERENCE' | 'COVER', file: File) => {
    const data = new FormData();
    data.append('file', file);
    return apiRequest<ExhibitVersion>(`${exhibit(v.id)}/files?revision=${v.revision}&kind=${kind}`, {
      method: 'POST',
      body: data,
    });
  },
  stages: (id: string) => apiRequest<ExhibitStage[]>(stages(id)),
  receipt: (id: string, key: string, signal?: AbortSignal) =>
    apiRequest<ExhibitStage | null>(`${stages(id)}/by-request/${encodeURIComponent(key)}`, {signal}),
  generate: (
    v: Pick<ExhibitVersion, 'id' | 'revision'>,
    kind: StageKind,
    prompt: string,
    idempotencyKey: string,
    referenceFileId?: string,
  ) =>
    apiRequest<ExhibitStage>(
      stages(v.id),
      write('POST', { revision: v.revision, kind, prompt, idempotencyKey, referenceFileId, confirmed: true }),
    ),
  resume: (v: ExhibitVersion, stageId: string) =>
    apiRequest<ExhibitStage>(
      `${stages(v.id)}/${encodeURIComponent(stageId)}/resume`,
      write('POST', { revision: v.revision }),
    ),
  reconcile: (v: ExhibitVersion, stageId: string, providerId: string) =>
    apiRequest<ExhibitStage>(
      `${stages(v.id)}/${encodeURIComponent(stageId)}/reconcile`,
      write('POST', { revision: v.revision, providerId }),
    ),
  cancel: (v: ExhibitVersion, stageId: string) =>
    apiRequest<ExhibitStage>(
      `${stages(v.id)}/${encodeURIComponent(stageId)}/cancel`,
      write('POST', { revision: v.revision }),
    ),
};
