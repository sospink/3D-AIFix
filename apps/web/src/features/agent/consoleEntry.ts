import type { ProjectRole } from '../production/types';

export type ConsoleMode = 'shared' | 'consult' | 'admin';
export interface ConsoleAccess {
  projectId: string;
  username: string;
  projectRole: ProjectRole;
  admin: boolean;
  canWrite: boolean;
  assetId: string | null;
  assetName: string | null;
  assetVersionId: string | null;
  taskIds: string[];
}

const scopeId = /^[A-Za-z0-9_-]{1,64}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

/** Build a local mount from the Java-confirmed identity and current route. */
export function nativeConsolePath(access: ConsoleAccess, projectId: string, mode: ConsoleMode, assetId = '', taskId?: string): string {
  if (!scopeId.test(projectId) || access.projectId !== projectId) throw new Error('项目授权已变化，请重新选择项目。');
  if (mode === 'admin' && !access.admin) throw new Error('只有平台管理员可以管理 Harness 配置。');
  if (mode === 'consult' && (!scopeId.test(assetId) || access.assetId !== assetId || !access.assetVersionId)) {
    throw new Error('当前项目未返回这项资产的可用版本。');
  }
  if (taskId && (mode !== 'shared' || !uuid.test(taskId) || !access.taskIds.includes(taskId))) {
    throw new Error('当前项目中没有此规划任务的会话授权。');
  }
  const mount = mode === 'consult' ? `consult/${assetId}` : mode;
  return `/harness-native/${projectId}/${mount}/` + (taskId ? `#task=${taskId}` : '');
}
