import type { ArchiveRecord, ModelFile } from '../features/production/types';
import { displayName } from './displayName';

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

export function archivedExhibitName(archive: ArchiveRecord): string {
  const asset = object(archive.manifest?.asset);
  const name = typeof asset?.name === 'string' && asset.name.trim()
    ? asset.name : archive.assetName || '归档资产';
  return displayName(name) || '归档资产';
}

export function archivedAppearanceLabel(archive: ArchiveRecord): string {
  const candidate = object(archive.manifest?.candidate);
  const quality = object(candidate?.quality);
  const appearance = object(quality?.appearance);
  return appearance?.texturesPreserved === true
    && appearance.patchAppearance === 'INFERRED_NOT_CAPTURED'
    ? '归档贴图 · 补片外观为推断' : '归档原材质';
}

/** Only the adopted version frozen in this archive may supply the exhibit. */
export function archivedExhibitFile(archive: ArchiveRecord): ModelFile | null {
  const candidate = object(archive.manifest?.candidate);
  const versionId = archive.candidateVersionId || archive.versionId;
  if (!versionId || candidate?.id !== versionId || !Array.isArray(candidate.files)) return null;
  const files: ModelFile[] = [];
  for (const entry of candidate.files) {
    const file = object(entry);
    if (!file || typeof file.role !== 'string' || !['candidate', 'preview'].includes(file.role) || typeof file.id !== 'string'
      || typeof file.name !== 'string' || typeof file.format !== 'string'
      || !['obj', 'stl', 'glb', 'ply'].includes(file.format.toLowerCase())
      || file.role === 'preview' && file.format.toLowerCase() !== 'glb'
      || typeof file.sha256 !== 'string' || typeof file.byteSize !== 'number'
      || file.byteSize <= 0 || file.versionId && file.versionId !== versionId
      || file.assetId && file.assetId !== archive.assetId
      || file.contentUrl !== `/api/v1/files/${file.id}/content`) continue;
    files.push({
      id: file.id, name: file.name, format: file.format, role: file.role,
      byteSize: file.byteSize, sha256: file.sha256, contentUrl: file.contentUrl,
    });
  }
  return files.find(file => file.format.toLowerCase() === 'glb')
    ?? files.find(file => file.role === 'candidate') ?? null;
}
