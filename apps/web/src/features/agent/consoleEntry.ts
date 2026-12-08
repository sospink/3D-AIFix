import type { AgentConsoleEntry } from '../production/types';

/** Only the Java-authorized, same-origin project mount may be framed. */
export function nativeConsolePath(entry: AgentConsoleEntry, projectId: string, origin: string, taskId?: string): string {
  if (entry.readOnly !== true || entry.scope !== 'GLOBAL_ADMIN_DIAGNOSTICS') throw new Error('运行台必须使用全局只读诊断模式。');
  const url = new URL(entry.entryUrl, origin);
  const expected = `/harness-native/${encodeURIComponent(projectId)}/`;
  if (!projectId || url.origin !== origin || url.pathname !== expected || url.search || url.hash || url.username || url.password) {
    throw new Error('运行台入口未通过平台同源路径校验。');
  }
  if (taskId && !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(taskId)) {
    throw new Error('规划任务标识不合法。');
  }
  return expected + (taskId ? '#task=' + taskId : '');
}
