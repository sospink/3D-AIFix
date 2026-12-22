import type { AssetRecord } from '../production/types';

/** Resolve a preview for this source generation; never use an unrelated history. */
export function previewFile(asset: AssetRecord) {
  if (asset.summary) return asset.summary.previewFile;
  const versions = asset.versions ?? [];
  const current = versions.find(version => version.id === asset.currentVersionId);
  if (!current) return null;
  const preview = current.files.find(file => file.role === 'preview');
  if (preview) return preview;
  if (current.kind !== 'SOURCE') return null;
  return versions.find(version => version.kind === 'CANONICAL' &&
    version.sourceVersionId === current.id)?.files.find(file => file.role === 'preview') ?? null;
}

/** Candidate measurements may follow only the candidate's own input ancestors. */
export function currentAnalysis(asset: AssetRecord) {
  const versions = asset.versions ?? [];
  let current = versions.find(version => version.id === asset.currentVersionId);
  const visited = new Set<string>();
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    if (current.analysis) return current.analysis;
    if (current.kind === 'SOURCE') {
      const sourceId = current.id;
      return versions.find(version => version.kind === 'CANONICAL' &&
        version.sourceVersionId === sourceId)?.analysis ?? null;
    }
    const parentId = current.sourceVersionId;
    current = versions.find(version => version.id === parentId);
  }
  return null;
}
