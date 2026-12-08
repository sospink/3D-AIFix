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
  selectedBoundary: string, parameters: Record<string, unknown> | undefined, singleBoundary?: string,
): boolean {
  if (savedGoal === composedGoal) return true;
  if (savedGoal !== editedGoal.trim()) return false;
  const pair = radialBoundaryPair(parameters);
  if (pair) return pair.includes(selectedBoundary);
  return (parameters?.boundaryLoopId ?? singleBoundary) === selectedBoundary;
}
