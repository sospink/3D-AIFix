import type { AssetVersion, Job, ModelFile, QualityReport } from '../production/types';
import { referenceSource } from './versionTrack';

export const phaseName: Record<string, string> = {
  READING: '读取网格',
  ANALYZING: '检查输入',
  PATCHING: '局部补面',
  CHECKING: '检查接缝',
  EXPORTING: '导出候选',
  VERIFYING: '复核导出文件',
  PUBLISHING: '保存候选',
};

export function progressCaption(task: Job) {
  if (task.status === 'QUEUED') return '等待计算节点';
  if (task.status === 'CANCEL_REQUESTED') return '正在取消';
  if (task.status === 'COMPLETED') return '读取修复结果';
  if (task.status !== 'RUNNING') return '等待任务状态';
  const name = phaseName[task.repairStage ?? ''] ?? '本地计算中';
  if (
    task.repairStage &&
    task.repairLoopTotal &&
    task.repairedLoops != null &&
    (task.repairStage === 'PATCHING' || task.repairedLoops > 0)
  )
    return `${name} · ${task.repairedLoops} / ${task.repairLoopTotal}`;
  return name;
}

export interface PlaybackRequest {
  taskId: string;
  inputId: string;
  scope: string;
  mode: 'live' | 'replay';
}

export interface PlaybackResult {
  file: ModelFile;
  quality: QualityReport;
}

export function playbackSources(input: AssetVersion | undefined, versions: AssetVersion[]) {
  if (input?.presetStage !== 'JOINED' || !input.analysis?.boundaryLoops.length) return;
  const source = referenceSource(input, versions)?.files.find(
    (f) => f.role === 'source' && f.format === 'glb'
  );
  const joined = input.files.find((f) => f.role === 'canonical' && f.format === 'glb');
  if (!source || !joined) return;
  return { source, joined, loops: input.analysis.boundaryLoops };
}

export function playbackResult(
  candidate: AssetVersion | undefined,
  taskId: string,
  inputId: string
): PlaybackResult | undefined {
  const q = candidate?.quality;
  if (
    !candidate ||
    candidate.kind !== 'CANDIDATE' ||
    candidate.taskId !== taskId ||
    candidate.sourceVersionId !== inputId ||
    !q?.multiBoundaryPatch?.perLoop?.length ||
    q.strategy !== 'multi_boundary_patch_v1' ||
    !q.multiBoundaryPatch.checksPassed
  )
    return;
  const file = candidate.files.find((f) => f.role === 'candidate' && f.format === 'glb');
  if (file) return { file, quality: q };
}
