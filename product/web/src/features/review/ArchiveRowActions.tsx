import { ArrowUpRight, Ellipsis } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export function ArchiveRowActions({ id, title, allowed, reason, open, files, download, creationAction }: {
  creationAction?: ReactNode;
  id: string; title: string; allowed: boolean; reason: string; open(): void; files(): void; download(): void;
}) {
  const [expanded, setExpanded] = useState(false);
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setExpanded(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [expanded]);
  return <div ref={root} className="archive-actions" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false); }}
    onKeyDown={e => { if (expanded && e.key === 'Escape') { setExpanded(false); trigger.current?.focus(); } }}>
    {creationAction}
    <button className="archive-detail-link" disabled={!allowed} title={allowed ? '归档详情' : reason} aria-label="归档详情" onClick={open}>详情 <ArrowUpRight size={14}/></button>
    <button ref={trigger} className="archive-more" aria-label={`${title}的更多操作`} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><Ellipsis size={19}/></button>
    <AnimatePresence>{expanded && <motion.div className="archive-popover" onClick={() => setExpanded(false)}
      initial={reduced ? false : { opacity: 0, y: -4, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: -3, scale: 0.98 }}
      transition={{ duration: reduced ? 0.01 : 0.14, ease: [0.23, 1, 0.32, 1] }}>
      <button onClick={files}>模型与文件</button>
      {allowed ? <><a href={`/api/v1/archives/${encodeURIComponent(id)}/manifest`} download>下载流程清单</a><button onClick={download}>下载完整归档包</button></> : <small>{reason}</small>}
    </motion.div>}</AnimatePresence>
  </div>;
}
