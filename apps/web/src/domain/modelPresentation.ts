import type { AssetVersion, ModelFile } from '../features/production/types';

/** Choose visual data from this version only; GLB retains its embedded appearance. */
export function modelPresentationFile(version?: AssetVersion | null): ModelFile | null {
  if (!version) return null;
  // A derivation staging record may still reference unnormalized source bytes.
  if (version.kind === 'CANONICAL' && !version.analysis && ['ANALYZING', 'FAILED'].includes(version.status)) return null;
  const roles = version.kind === 'SOURCE' ? ['source'] : version.kind === 'CANDIDATE'
    ? ['candidate', 'preview'] : ['canonical', 'preview'];
  const files = version.files.filter(file => roles.includes(file.role.toLowerCase())
    && ['obj', 'stl', 'glb', 'ply'].includes(file.format.toLowerCase()));
  return preferredPreviewFile(files);
}

/** Callers supply only files belonging to the selected version and permitted roles. */
export function preferredPreviewFile(files: readonly ModelFile[]): ModelFile | null {
  return files.find(file => file.role.toLowerCase() === 'preview' && file.format.toLowerCase() === 'glb')
    ?? files.find(file => file.format.toLowerCase() === 'glb')
    ?? files.find(file => file.role.toLowerCase() !== 'preview') ?? files[0] ?? null;
}
