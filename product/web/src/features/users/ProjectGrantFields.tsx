import { X } from 'lucide-react';
import { useState } from 'react';
import { ProjectPickerDialog } from '../projects/ProjectPickerDialog';
import { displayName } from '../../domain/displayName';
import { StudioSelect } from '../../components/StudioSelect';
import type { Project } from '../production/types';
import type { ProjectGrant } from './personnelApi';
import { label, Pagination } from '../production/ui';

export const MEMBER_ROLE_OPTIONS = [
  { value: 'EDITOR', label: '操作员' }, { value: 'REVIEWER', label: '评审员' }, { value: 'VIEWER', label: '访客' },
];
export function ProjectGrantFields({ projects, value, onChange, disabled, defaultRole = 'EDITOR', pagedPicker = false }: {
  projects: Project[]; value: ProjectGrant[]; onChange: (grants: ProjectGrant[]) => void; disabled?: boolean;
  defaultRole?: Exclude<ProjectGrant['role'], 'OWNER'>;
  pagedPicker?: boolean;
}) {
  const [picking, setPicking] = useState(false), [page, setPage] = useState(1);
  const [chosen, setChosen] = useState<Project[]>([]);
  const projectName = (id: string) => (chosen.find(p => p.id === id) ?? projects.find(p => p.id === id))?.name ?? id;
  const available = projects.filter(project => !value.some(grant => grant.projectId === project.id));
  return <fieldset className="personnel-grants" disabled={disabled}>
    <legend>所属项目与角色</legend>
    {!value.length && <p className="live-muted">尚未分配项目。普通账号分配后才能访问对应项目。</p>}
    {value.slice((page-1)*8,page*8).map(grant => <div key={grant.projectId} className="personnel-grant-row">
      <div className="personnel-grant-name">{projectName(grant.projectId)}</div>
      {grant.role === 'OWNER' ? <span className="live-tag">项目所有者 · 受保护</span> : <>
        <StudioSelect aria-label={`${projects.find(project => project.id === grant.projectId)?.name || '项目'}的角色`}
          value={grant.role} options={MEMBER_ROLE_OPTIONS} disabled={disabled}
          onValueChange={role => onChange(value.map(item => item.projectId === grant.projectId ? { ...item, role: role as ProjectGrant['role'] } : item))} />
        <button className="live-icon" type="button" aria-label={`移除${projects.find(project => project.id === grant.projectId)?.name || '项目'}授权`}
          disabled={disabled} onClick={() => onChange(value.filter(item => item.projectId !== grant.projectId))}><X size={15} /></button>
      </>}
    </div>)}
    {value.length > 8 && <Pagination page={page} size={8} total={value.length} change={setPage}/>}
    {pagedPicker && <button type="button" className="live-btn secondary" disabled={disabled || value.length >= 100} onClick={() => setPicking(true)}>添加所属项目</button>}
    {picking && <ProjectPickerDialog title="添加所属项目" excluded={new Set(value.map(g=>g.projectId))} onClose={() => setPicking(false)} onSelect={project => {
      if (!project) return;
      setPicking(false); setChosen(previous => [...previous.filter(p => p.id !== project.id),project]);
      onChange([...value,{ projectId: project.id, role: defaultRole }]); setPage(Math.ceil((value.length+1)/8));
    }}/>}
    {!pagedPicker && !!available.length && <StudioSelect aria-label="添加所属项目" value="" disabled={disabled} placeholder="添加所属项目"
      options={available.map(project => ({ value: project.id, label: `${displayName(project.name)}${project.status === 'ARCHIVED' ? ' · 已归档' : ''}` }))}
      onValueChange={projectId => onChange([...value, { projectId, role: defaultRole }])} />}
    {!available.length && !projects.length && <p className="live-muted">尚无可分配项目，可先创建项目。</p>}
    <small className="live-muted">操作员负责分析与修复，评审员负责采用或驳回，访客只读。{value.some(grant => grant.role === 'OWNER') && ` ${label('OWNER')}不能在此移除或降级。`}</small>
  </fieldset>;
}
