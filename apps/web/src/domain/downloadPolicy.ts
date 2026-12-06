import type { AssetVersion, ModelFile, ProjectRole } from '../features/production/types';
export const DOWNLOAD_CATEGORIES = ['SOURCE', 'WORKING', 'CANDIDATE', 'REPORT', 'REFERENCE', 'ARCHIVE'] as const;
export type DownloadCategory = typeof DOWNLOAD_CATEGORIES[number];
export type DownloadEffective = Record<DownloadCategory, boolean>;
export type DownloadRules = Record<ProjectRole, DownloadEffective>;
export interface DownloadPolicy {
  projectId: string; revision: number; rules: DownloadRules; currentRole: ProjectRole;
  effective: DownloadEffective; canManage: boolean; updatedBy: string | null; updatedAt: string | null;
}
export interface DownloadPolicyDraft { baseRevision: number; rules: DownloadRules; baseRules: DownloadRules; }
export const DOWNLOAD_ROLES: ProjectRole[] = ['OWNER', 'EDITOR', 'REVIEWER', 'VIEWER'];
export const DOWNLOAD_LABELS: Record<DownloadCategory, string> = {
  SOURCE: '原始模型', WORKING: '工作模型', CANDIDATE: '候选与补片', REPORT: '报告文件', REFERENCE: '参考图片', ARCHIVE: '归档与清单',
};
export function downloadEffective(allowed: boolean): DownloadEffective {
  return Object.fromEntries(DOWNLOAD_CATEGORIES.map(category => [category, allowed])) as DownloadEffective;
}
export function allDownloadRules(allowed: boolean): DownloadRules {
  return Object.fromEntries(DOWNLOAD_ROLES.map(role => [role, downloadEffective(allowed)])) as DownloadRules;
}
export function sameDownloadRules(a: DownloadRules, b: DownloadRules): boolean {
  return DOWNLOAD_ROLES.every(role => DOWNLOAD_CATEGORIES.every(category => a[role][category] === b[role][category]));
}
export function cloneDownloadRules(rules: DownloadRules): DownloadRules {
  return Object.fromEntries(DOWNLOAD_ROLES.map(role => [role, { ...rules[role] }])) as DownloadRules;
}
export function validateDownloadRules(value: unknown): value is DownloadRules {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== DOWNLOAD_ROLES.length) return false;
  return DOWNLOAD_ROLES.every(role => {
    const row = (value as DownloadRules)[role];
    return row && typeof row === 'object' && !Array.isArray(row) && Object.keys(row).length === DOWNLOAD_CATEGORIES.length &&
      DOWNLOAD_CATEGORIES.every(category => typeof row[category] === 'boolean');
  });
}
export function readDownloadPolicyDraft(raw: string | null): DownloadPolicyDraft | null {
  try {
    const value = JSON.parse(raw ?? 'null') as DownloadPolicyDraft | null;
    if (!value || !Number.isSafeInteger(value.baseRevision) || value.baseRevision < 0 ||
      !validateDownloadRules(value.rules) || !validateDownloadRules(value.baseRules)) return null;
    return { baseRevision: value.baseRevision, rules: cloneDownloadRules(value.rules), baseRules: cloneDownloadRules(value.baseRules) };
  } catch { return null; }
}
export function modelDownloadCategory(version: Pick<AssetVersion, 'kind'>, file: Pick<ModelFile, 'role'>): DownloadCategory {
  if (file.role.toLowerCase() === 'report') return 'REPORT';
  return version.kind === 'SOURCE' ? 'SOURCE' : version.kind === 'CANDIDATE' ? 'CANDIDATE' : 'WORKING';
}
export function downloadDeniedMessage(category: DownloadCategory): string {
  return `当前项目的文件访问策略不允许本角色读取${DOWNLOAD_LABELS[category]}。请联系项目所有者或管理员调整。`;
}
/** Cache scope includes identity and actual effective flags, never only file ID. */
export function downloadPolicyCacheKey(identity: string, policy: DownloadPolicy | null): string {
  return policy ? `${identity}|r${policy.revision}|${policy.currentRole}|${DOWNLOAD_CATEGORIES.map(category => policy.effective[category] ? '1' : '0').join('')}` : `${identity}|pending`;
}
