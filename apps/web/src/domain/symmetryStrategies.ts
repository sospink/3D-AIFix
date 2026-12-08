export function requiresConfirmedSymmetryPlane(strategy?: string): boolean {
  return strategy === 'mirror_patch_v1' || strategy === 'local_symmetry_patch_v1';
}
