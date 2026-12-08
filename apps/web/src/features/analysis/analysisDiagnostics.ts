import { batchBoundaryIds } from '../../domain/repairTargets';
import type { MeshAnalysis, QualityReport } from '../production/types';

export function supportsTopologyCleanup(analysis?: MeshAnalysis | null) {
  return analysis?.topologyCleanup?.eligible === true &&
    analysis.supportedStrategies.includes('topology_cleanup_v1');
}

export function measuredBatch(analysis?: MeshAnalysis | null) {
  if (!analysis?.multiBoundaryPatch?.eligible || !analysis.supportedStrategies.includes('multi_boundary_patch_v1')) return null;
  const ids = batchBoundaryIds(analysis.multiBoundaryPatch.boundaryLoopIds);
  return ids?.every(id => analysis.boundaryLoops.some(loop => loop.id === id)) ? ids : null;
}

export function geometryPreservationPassed(report: QualityReport) {
  if (report.strategy === 'multi_boundary_patch_v1') {
    const evidence = report.multiBoundaryPatch;
    return evidence?.checksPassed === true && evidence.retainedFacesPreserved && evidence.allVerticesPreserved &&
      !!batchBoundaryIds(evidence.closedBoundaryLoopIds) && report.patchFaceCount > 0 && report.observedVerticesMaxDeltaMm === 0;
  }
  if (report.strategy !== 'topology_cleanup_v1') return report.observedFacesPreserved === true;
  const cleanup = report.topologyCleanup;
  return cleanup?.checksPassed === true && cleanup.retainedFacesPreserved === true &&
    cleanup.allVerticesPreserved === true && cleanup.removedFaceCount > 0 && report.observedVerticesMaxDeltaMm === 0;
}

export function automaticRepairBlocked(analysis: MeshAnalysis | null | undefined) {
  return !!analysis && (!!analysis.automaticRepairBlockers?.length ||
    !!analysis.diagnostics?.some(item => item.blocksAutomaticRepair));
}
export function measuredValue(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return '未记录';
  return new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 5 }).format(value);
}
