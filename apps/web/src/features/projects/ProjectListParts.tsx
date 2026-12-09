import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowUpRight, Ellipsis, Folder } from 'lucide-react';
import { AssetPreview, previewFile } from '../assets/AssetPreview';
import { liveApi } from '../production/api';
import { useRemote } from '../production/ui';
import type { Project, Session } from '../production/types';
import { DownloadPolicyProvider } from './DownloadPolicyProvider';
import { canManageProject, projectArchived } from '../../domain/projectAccess';

export function ProjectCover({project,session}:{project:Project;session:Session}) {
  const {data}=useRemote(`${session.username}:${project.id}`,()=>liveApi.assets(project.id,'',1,6));
  const candidates=data?.items.filter(row=>previewFile(row));
  const asset=candidates?.find(row=>(previewFile(row)?.byteSize ?? Infinity) <= 30*1024*1024) ?? candidates?.[0];
  return <div className="project-cover">{asset ? <DownloadPolicyProvider projectId={project.id} username={session.username} globalRole={session.role} projectRole={project.currentRole}><AssetPreview asset={asset} compact /></DownloadPolicyProvider> : <Folder size={32} strokeWidth={1.2} aria-label="暂无模型封面"/>}</div>;
}
export function ProjectNumbers({id}:{id:string}) {
  const {data,error,reload}=useRemote(id,()=>liveApi.projectOverview(id,7));
  return <><dl className="project-numbers">{[['资产',data?.metrics.assetTotal],['待评审',data?.metrics.pendingReviewTotal],['已归档',data?.metrics.archivedAssetTotal]].map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value??'—'}</dd></div>)}</dl>{!!error&&<button className="live-text-button" onClick={reload}>重试统计</button>}</>;
}
export function ProjectActions({project,session,enter,details,edit,lifecycle,remove}:{project:Project;session:Session;enter:()=>void;details:()=>void;edit:()=>void;lifecycle:()=>void;remove:()=>void}) {
  const [open,setOpen]=useState(false), ref=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  const reduced=useReducedMotion();
  useEffect(()=>{if(!open)return;const away=(e:PointerEvent)=>{if(!ref.current?.contains(e.target as Node))setOpen(false)};const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);trigger.current?.focus()}};document.addEventListener('pointerdown',away);document.addEventListener('keydown',key);return()=>{document.removeEventListener('pointerdown',away);document.removeEventListener('keydown',key)}},[open]);
  const archived=projectArchived(project),manage=canManageProject(project,session);const action=(fn:()=>void)=>{setOpen(false);fn()};
  return <div className="project-actions" ref={ref} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false)}}><button className="project-enter" onClick={enter}>{archived?'查看历史':'进入项目'} <ArrowUpRight size={16}/></button><button className="project-more" ref={trigger} aria-expanded={open} aria-label={`${project.name}的更多操作`} onClick={()=>setOpen(!open)}><Ellipsis size={20}/></button><AnimatePresence>{open&&<motion.div className="project-action-list" initial={reduced?false:{opacity:0,y:-4,scale:.98}} animate={{opacity:1,y:0,scale:1}} exit={reduced?{opacity:0}:{opacity:0,y:-3,scale:.98}} transition={{duration:reduced?.01:.14,ease:[.23,1,.32,1]}}><button onClick={()=>action(details)}>项目详情</button>{manage&&<>{!archived&&<button onClick={()=>action(edit)}>编辑项目</button>}<button onClick={()=>action(lifecycle)}>{archived?'恢复项目':'归档项目'}</button>{!archived&&<button className="danger" onClick={()=>action(remove)}>删除项目</button>}</>}</motion.div>}</AnimatePresence></div>;
}
