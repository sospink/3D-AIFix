export function radialBoundaryPair(parameters: Record<string, unknown> | undefined): string[] | null {
  const ids = parameters?.boundaryLoopIds;
  if (!Array.isArray(ids) || ids.length !== 2 ||
    !ids.every((id): id is string => typeof id === 'string' && /^B[0-9]{3,6}$/.test(id)) ||
    new Set(ids).size !== 2) return null;
  return ids;
}

export function radialPairIsSaved(
  parameters: Record<string, unknown> | undefined,
  selections: readonly { boundaryLoopId: string; role: string }[],
): boolean {
  const pair = radialBoundaryPair(parameters);
  return !!pair && pair.every(id => selections.some(item => item.boundaryLoopId === id && item.role === 'REPAIR'));
}

/** API-created plans need not contain the UI's optional textual boundary suffix. */
export function savedRepairGoalMatches(
  savedGoal: string | undefined, editedGoal: string, composedGoal: string,
  selectedBoundary: string, parameters: Record<string, unknown> | undefined, singleBoundary?: string, savedBatch?: readonly string[],
): boolean {
  if (savedGoal === composedGoal) return true;
  if (savedGoal !== editedGoal.trim()) return false;
  if (savedBatch) {
    const ids = batchBoundaryIds(parameters?.boundaryLoopIds);
    return !!ids && sameBoundarySet(savedBatch, ids);
  }
  const pair = radialBoundaryPair(parameters);
  if (pair) return pair.includes(selectedBoundary);
  return (parameters?.boundaryLoopId ?? singleBoundary) === selectedBoundary;
}

export function batchBoundaryIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8 ||
    !value.every((id): id is string => typeof id === 'string' && /^B[0-9]{3,6}$/.test(id)) ||
    new Set(value).size !== value.length) return null;
  return value;
}

export function savedBatchTargets(measured: readonly string[] | null, selections: readonly {boundaryLoopId: string; role: string}[]) {
  if (!measured || !sameBoundarySet(measured, selections.map(row => row.boundaryLoopId)) ||
    selections.some(row => row.role !== 'REPAIR' && row.role !== 'OPENING')) return null;
  return batchBoundaryIds(selections.filter(row => row.role === 'REPAIR').map(row => row.boundaryLoopId));
}

export function sameBoundarySet(expected: readonly string[], actual: readonly string[]) {
  return expected.length === actual.length && expected.every(id => actual.includes(id));
}
