import { useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowUpRight, Box, Check, Focus, RotateCw } from 'lucide-react';
import { ArchiveExhibitModel } from '../review/ArchiveExhibitModel';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import { modelDownloadCategory } from '../../domain/downloadPolicy';
import type { AssetRecord } from '../production/types';
import type { AssetLibraryEntry } from './AssetLibraryPage';
import { previewFile } from './assetLineage';
import './AssetStage.css';

export function StageModel({asset}:{asset:AssetRecord}) {
  const access=useDownloadAccess();
  const [spin,setSpin]=useState(false),[reset,setReset]=useState(0);
  const file=previewFile(asset), kind=asset.summary?.previewVersionKind;
  if (!file || !kind) return <span className="stage-message">等待模型预览</span>;
  const category=modelDownloadCategory({kind},file);
  if(access.projectId!==asset.projectId || !access.allowed(category))return <span className="stage-message">{access.reason(category)}</span>;
  return <><ArchiveExhibitModel file={file} finish="original" spinning={spin} reset={reset} gallery />
    <div className="stage-tools"><button type="button" aria-pressed={spin} onClick={()=>setSpin(!spin)}><RotateCw size={15}/>{spin?'暂停':'旋转'}</button><button type="button" onClick={()=>{setSpin(false);setReset(r=>r+1)}}><Focus size={15}/>复位</button></div></>;
}
export function AssetStage({items,total,artwork,model,open,pager}:{items:AssetLibraryEntry[];total:number;artwork?:(a:AssetLibraryEntry,compact?:boolean)=>ReactNode;model:(a:AssetLibraryEntry)=>ReactNode;open:(a:AssetLibraryEntry)=>void;pager?:ReactNode}) {
  const [selected,setSelected]=useState('');
  const reduced=useReducedMotion();
  const asset=items.find(a=>a.id===selected)??items[0];
  if(!asset)return null;
  const dimensions=asset.dimensionsSummary.match(/([\d.]+) × ([\d.]+) × ([\d.]+) mm/);
  return <div className="asset-stage"><section className="stage-show" aria-label="三维资产展台">
    {model(asset)}
    {dimensions&&<div className="stage-dimensions" aria-label="输入包围盒尺寸"><span className="stage-height">{dimensions[2]} mm</span><span className="stage-width">{dimensions[1]} mm</span></div>}
    <motion.div key={`stage-caption-${asset.id}`} className="stage-caption"
      initial={reduced ? false : { opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0.01 : 0.18, ease: [0.23, 1, 0.32, 1] }}>
      <span className="stage-version"><Box size={13}/>{asset.statusLabel} · {asset.version}</span><h2>{asset.displayTitle}</h2><p>{asset.sourceType} · {asset.dimensionsSummary}</p><button onClick={()=>open(asset)}>{asset.actionLabel}<ArrowUpRight size={16}/></button>
    </motion.div>
  </section>
    <aside className="stage-index" aria-label="项目资产">
      <h2>项目资产 <small>{String(total).padStart(2,'0')}</small></h2>
      <div className="stage-items">
        {items.map(row => (
          <button type="button" className="stage-item" key={row.id} aria-pressed={asset.id === row.id} onClick={() => setSelected(row.id)}>
            <span className="stage-thumb">
              {artwork?.(row,true)}
              {asset.id === row.id && <motion.span className="stage-check" aria-hidden="true"
                initial={reduced ? false : { opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={reduced ? { duration: 0.01 } : { type: 'spring', stiffness: 460, damping: 26 }}>
                <Check size={13} strokeWidth={3}/>
              </motion.span>}
            </span>
            <span className="stage-item-copy">
              <strong title={row.displayTitle}>{row.displayTitle}</strong>
              <small data-stage={row.status}>{row.statusLabel} · {row.id.slice(0,8)}</small>
            </span>
          </button>
        ))}
      </div>
      <footer>{pager}</footer>
    </aside>
  </div>;
}
