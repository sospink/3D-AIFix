import type { CSSProperties, ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { AppIcon } from './AppIcon';

interface StudioAgentPanelProps {
  label: string;
  title: string;
  status: string;
  tabs: ReactNode;
  closeLabel: string;
  closeTitle?: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  testId?: string;
  closeTestId?: string;
}

export function StudioAgentPanel({
  label, title, status, tabs, closeLabel, closeTitle, onClose, children,
  className = '', style, testId, closeTestId,
}: StudioAgentPanelProps) {
  const reducedMotion = useReducedMotion();
  return (
    <motion.aside
      aria-label={label}
      data-testid={testId}
      initial={{ opacity: 0, y: -8, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.985 }}
      transition={{ duration: reducedMotion ? 0.01 : 0.2, ease: [0.2, 0, 0, 1] }}
      style={style}
      className={`studio-agent-aside pointer-events-auto floating-panel-craft rounded-[10px] max-h-full flex flex-col overflow-hidden ${className}`}
    >
      <div className="studio-panel-head px-lg pt-md pb-sm flex flex-col gap-sm shrink-0 border-b border-[#2B3136]">
        <div className="flex items-center justify-between gap-sm">
          <div className="flex items-center gap-2 min-w-0">
            <span aria-hidden="true" className="w-[7px] h-[7px] rounded-full bg-[#EDB263] shrink-0" />
            <h2 className="font-heading text-[14px] font-semibold text-[#F0EEE9]">{title}</h2>
            <span className="px-2 py-[1px] rounded-full bg-[#24282B] border border-[#33393E] font-caption text-[11px] text-[#BBC0C5] truncate">
              {status}
            </span>
          </div>
          <button
            type="button" data-testid={closeTestId} onClick={onClose}
            title={closeTitle ?? closeLabel} aria-label={closeLabel}
            className="w-[28px] h-[28px] rounded-[6px] hover:bg-[#2C3135] text-[#929CA5] hover:text-[#F0EEE9] inline-flex items-center justify-center transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80"
          >
            <AppIcon name="panel_close" size={15} />
          </button>
        </div>
        {tabs}
      </div>
      {children}
    </motion.aside>
  );
}
