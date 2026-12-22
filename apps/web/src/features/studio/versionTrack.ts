import type { AssetVersion, RepairPlan } from '../production/types';
import { label } from '../production/ui';
import type { VersionSummary } from './StudioHistory';

/** Never substitute the newest upload for the scan used to prepare this repair. */
export function referenceSource(input: AssetVersion | undefined, versions: AssetVersion[]) {
  if (!input?.presetSourceVersionId) return undefined;
  return versions.find(version => version.kind === 'SOURCE' && version.id === input.presetSourceVersionId);
}

export interface TrackItem {
  id: string;
  label: string;
  sublabel: string;
  sublabelClass: string;
  title?: string;
  previewUrl?: string;
  formatLabel?: string;
  disabledReason?: string;
  dashed?: boolean;
}

export function versionTrackItems(
  newestFirst: VersionSummary[],
  plan: RepairPlan | null,
  visual: (version: VersionSummary) => Pick<TrackItem, 'previewUrl' | 'formatLabel'>,
  matchedSource?: string,
): TrackItem[] {
  const items: TrackItem[] = [];
  const references = new Set(newestFirst.map(v => v.presetSourceVersionId).filter(Boolean));
  if (matchedSource) references.add(matchedSource);
  for (const version of [...newestFirst].reverse()) {
    // A staged copy is only a task input. Its file remains in the full history.
    if (version.presetStage === 'STAGING' && version.status === 'READY') continue;
    const original = version.kind === 'SOURCE';
    const result = version.kind === 'CANDIDATE';
    const joined = version.presetStage === 'JOINED';
    const preparing = version.presetStage === 'STAGING';
    const initial = !original && !result && references.has(version.sourceVersionId);
    const name = original ? '原始扫描' : result ? '修复结果' : preparing ? '匹配参考' :
      joined ? '前臂试拼' : initial ? '缺损分析' : '工作模型';
    const status = version.status !== 'READY' ? label(version.status) :
      original ? references.has(version.id) ? '缺臂原件' : '原始文件' :
      result ? '待评审' : joined ? '补缝前' : initial ? '主体网格' : '已分析';
    items.push({
      id: version.id, label: name, sublabel: status,
      title: `${name} · ${status} · ${version.id.slice(0, 8)}`,
      sublabelClass: ['FAILED', 'REJECTED'].includes(version.status) ? 'text-error' :
        version.status === 'ADOPTED' ? 'text-success' : 'text-text-muted',
      ...visual(version),
    });
    if (plan?.assetVersionId === version.id) {
      items.push({
        id: plan.id, label: '修复方案', sublabel: label(plan.status), dashed: true,
        title: `查看方案 · ${plan.id.slice(0, 8)}`, sublabelClass: 'text-text-secondary',
      });
    }
  }
  return items;
}
