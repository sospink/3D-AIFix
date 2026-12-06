import type { Project, Session } from '../features/production/types';
export const PROJECT_ARCHIVED_REASON = '项目已归档，内容只读。仍可查看历史与下载文件；由项目所有者或管理员恢复后继续编辑。';
export const projectArchived = (project: Pick<Project, 'status'>) => project.status === 'ARCHIVED';
export function canEditProjectContent(project: Project, session: Session) {
  return session.authenticated && !projectArchived(project) && (session.role === 'ADMIN' || ['OWNER', 'EDITOR'].includes(project.currentRole));
}
export function canReviewProjectContent(project: Project, session: Session) {
  return session.authenticated && !projectArchived(project) && (session.role === 'ADMIN' || ['OWNER', 'REVIEWER'].includes(project.currentRole));
}
export function canManageProject(project: Project, session: Session) {
  return session.authenticated && (session.role === 'ADMIN' || project.currentRole === 'OWNER');
}
