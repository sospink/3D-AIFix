import type { AssetRecord, AssetVersion, MeshAnalysis, ModelFile } from '../features/production/types';

export interface OverviewGeometry {
  input: AssetVersion | null;
  candidate: AssetVersion | null;
  inputFile: ModelFile | null;
  candidateFile: ModelFile | null;
  patchFile: ModelFile | null;
  analysis: MeshAnalysis | null;
}

const visibleCandidate = (version: AssetVersion) =>
  version.kind === 'CANDIDATE' && ['READY', 'ADOPTED'].includes(version.status);
const newest = (versions: AssetVersion[]) => [...versions].sort((a, b) =>
  (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.id.localeCompare(b.id)).at(-1) ?? null;

/** Preview only a real primary geometry file; thumbnail GLB units must not be mixed with OBJ patches. */
export function overviewModelFile(version: AssetVersion | null): ModelFile | null {
  if (!version) return null;
  const role = version.kind === 'SOURCE' ? 'source' : version.kind === 'CANONICAL' ? 'canonical' : 'candidate';
  return version.files.find(file => file.role === role && ['obj', 'stl', 'glb', 'ply'].includes(file.format.toLowerCase())) ?? null;
}

/**
 * The overview follows the current source generation. An adopted version from an
 * older upload, or a completed candidate for a different input, is never a substitute.
 */
export function overviewGeometry(asset: (AssetRecord & { adoptedVersionId?: string }) | null): OverviewGeometry {
  const empty: OverviewGeometry = { input: null, candidate: null, inputFile: null, candidateFile: null, patchFile: null, analysis: null };
  if (!asset) return empty;
  const versions = asset.versions ?? [];
  const current = versions.find(version => version.id === asset.currentVersionId);
  if (!current) return empty;
  let input: AssetVersion | null = current.kind === 'CANDIDATE'
    ? versions.find(version => version.id === current.sourceVersionId && version.kind !== 'CANDIDATE') ?? null
    : current.kind === 'SOURCE'
      ? newest(versions.filter(version => version.kind === 'CANONICAL' && version.sourceVersionId === current.id && version.status === 'READY')) ?? current
      : current;
  const inputId = input?.id;
  const candidates = inputId ? versions.filter(version => visibleCandidate(version) && version.sourceVersionId === inputId) : [];
  const adopted = candidates.find(version => version.id === asset.adoptedVersionId);
  const candidate = adopted ?? (visibleCandidate(current) && current.sourceVersionId === input?.id
    ? current : newest(candidates));
  if (candidate) input = versions.find(version => version.id === candidate.sourceVersionId) ?? input;
  const inputFile = overviewModelFile(input), candidateFile = overviewModelFile(candidate);
  const patch = candidateFile ? candidate?.files.find(file => file.role === 'patch' &&
    ['obj', 'stl', 'glb', 'ply'].includes(file.format.toLowerCase())) ?? null : null;
  // Normalized GLB uses metres, other Worker formats use millimetres. A viewport
  // has one coordinate scale, so it must not overlay differently scaled formats.
  const patchFile = patch && candidateFile &&
    (patch.format.toLowerCase() === 'glb') === (candidateFile.format.toLowerCase() === 'glb') ? patch : null;
  return {
    input, candidate, inputFile, candidateFile, patchFile,
    analysis: input?.kind === 'CANONICAL' ? input.analysis ?? null : null,
  };
}

export function overviewModelCoordinates(version: AssetVersion | null, file: ModelFile | null, asset: AssetRecord) {
  return {
    upAxis: version?.kind === 'SOURCE' ? version.sourceUpAxis ?? asset.upAxis : 'Y' as const,
    coordinateScale: version?.kind !== 'SOURCE' && file?.format.toLowerCase() === 'glb' ? 1000 : 1,
  };
}
