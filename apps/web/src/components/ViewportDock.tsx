import React, { useRef, type CSSProperties } from 'react';
import { useReducedMotion } from 'motion/react';
import { AppIcon, IconName } from './AppIcon';
import { SpatialInteractionMode } from './SpatialViewport3D';

interface ViewportDockProps {
  interactionMode: SpatialInteractionMode;
  measureEnabled: boolean;
  wireframeEnabled: boolean;
  showPatchControls: boolean;
  patchOnly: boolean;
  patchOpacityPct: number;
  compact?: boolean;
  onSetInteractionMode: (mode: SpatialInteractionMode) => void;
  onToggleMeasure: () => void;
  onToggleWireframe: () => void;
  onTogglePatchOnly: () => void;
  onChangePatchOpacity: (pct: number) => void;
  onResetCamera: () => void;
  selectionDisabledReason?: string;
  measurementDisabledReason?: string;
  measurementTitle?: string;
}

interface DockToolDef {
  id: string;
  label: string;
  icon: IconName;
  title: string;
  active: boolean;
  onClick: () => void;
  disabledReason?: string;
}

/**
 * Floating bottom viewport Dock inspired by React Bits Dock:
 * - Compact dark graphite pill with delicate top edge highlight
 * - Proximity magnification capped strictly at 1.12x on inner icon only (zero React re-renders)
 * - Outer button boxes and Dock container dimensions remain completely stationary (no frame jumping)
 */
export const ViewportDock: React.FC<ViewportDockProps> = ({
  interactionMode,
  measureEnabled,
  wireframeEnabled,
  showPatchControls,
  patchOnly,
  patchOpacityPct,
  compact = false,
  onSetInteractionMode,
  onToggleMeasure,
  onToggleWireframe,
  onTogglePatchOnly,
  onChangePatchOpacity,
  onResetCamera,
  selectionDisabledReason,
  measurementDisabledReason,
  measurementTitle,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const dockRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const iconRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const centersRef = useRef<Record<string, number>>({});

  const primaryTools: DockToolDef[] = [
    {
      id: 'orbit',
      label: '查看',
      icon: 'visibility',
      title: '自由旋转观察模型（隐藏选区标注）',
      active: interactionMode === 'orbit',
      onClick: () => onSetInteractionMode('orbit'),
    },
    {
      id: 'select',
      label: '选区',
      icon: 'select_all',
      title: '点选三维缺损区域并联动右侧 Agent 面板',
      active: interactionMode === 'select',
      onClick: () => onSetInteractionMode('select'),
      disabledReason: selectionDisabledReason,
    },
    {
      id: 'measure',
      label: '测量',
      icon: 'straighten',
      title: measurementTitle ?? '叠加三维尺寸标尺与刻度网格',
      active: measureEnabled,
      onClick: onToggleMeasure,
      disabledReason: measurementDisabledReason,
    },
    {
      id: 'wireframe',
      label: '线框',
      icon: 'grid_on',
      title: '叠加三角网格线框视图',
      active: wireframeEnabled,
      onClick: onToggleWireframe,
    },
  ];

  const measureCenters = () => {
    const next: Record<string, number> = {};
    for (const [id, btn] of Object.entries(itemRefs.current)) {
      if (!btn) continue;
      const rect = btn.getBoundingClientRect();
      next[id] = rect.left + rect.width / 2;
    }
    centersRef.current = next;
  };

  const applyProximity = (clientX: number | null) => {
    if (prefersReducedMotion) return;
    const radius = 92;
    for (const [id, icon] of Object.entries(iconRefs.current)) {
      if (!icon) continue;
      if (clientX === null) {
        icon.style.transition = 'transform 180ms cubic-bezier(0.23, 1, 0.32, 1)';
        icon.style.transform = 'scale(1)';
        continue;
      }
      const center = centersRef.current[id];
      if (center === undefined) continue;
      const dist = Math.abs(clientX - center);
      const scale = dist >= radius ? 1 : 1 + 0.12 * Math.cos((dist / radius) * (Math.PI / 2));
      icon.style.transition = 'transform 100ms ease-out';
      icon.style.transform = `scale(${scale.toFixed(3)})`;
    }
  };

  const btnHeight = compact ? 'h-[32px]' : 'h-[36px]';
  const patchPct = Math.max(0, Math.min(100, ((patchOpacityPct - 20) / 80) * 100));

  return (
    <div
      ref={dockRef}
      role="toolbar"
      aria-label="三维视口工具栏"
      onMouseEnter={measureCenters}
      onMouseMove={(e) => applyProximity(e.clientX)}
      onMouseLeave={() => applyProximity(null)}
      className={`pointer-events-auto dock-surface-craft rounded-full ${
        compact ? 'px-[5px] py-[4px]' : 'px-[6px] py-[5px]'
      } flex items-center gap-[2px] shrink-0 select-none`}
    >
      {primaryTools.map((tool) => (
        <button
          key={tool.id}
          ref={(el) => {
            itemRefs.current[tool.id] = el;
          }}
          type="button"
          title={tool.disabledReason ?? tool.title}
          aria-label={tool.label}
          aria-pressed={tool.active}
          disabled={!!tool.disabledReason}
          onClick={tool.onClick}
          className={`${btnHeight} ${
            compact ? 'px-[10px]' : 'px-[12px]'
          } rounded-full inline-flex items-center justify-center gap-1.5 font-label text-[12px] whitespace-nowrap transition-[color,background-color,transform] duration-150 active:not-disabled:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed ${
            tool.active
              ? 'bg-[#2B251D] text-[#EDB263] shadow-[inset_0_1px_0_rgba(226,230,38,0.2)]'
              : 'text-[#BBC0C5] hover:text-[#F0EEE9] hover:bg-[#272C31]/80'
          }`}
        >
          <span
            ref={(el) => {
              iconRefs.current[tool.id] = el;
            }}
            className="inline-flex items-center justify-center will-change-transform"
          >
            <AppIcon name={tool.icon} size={compact ? 15 : 16} />
          </span>
          <span className="hidden sm:inline">{tool.label}</span>
        </button>
      ))}

      {showPatchControls && (
        <>
          <span className="w-[1px] h-[18px] bg-[#33393E] mx-1 shrink-0" aria-hidden="true" />
          <button
            ref={(el) => {
              itemRefs.current['patchOnly'] = el;
            }}
            type="button"
            title="弱化保留几何，仅高亮新增补片"
            aria-label="仅看补片"
            aria-pressed={patchOnly}
            onClick={onTogglePatchOnly}
            className={`${btnHeight} px-[10px] rounded-full inline-flex items-center justify-center gap-1.5 font-label text-[12px] whitespace-nowrap transition-[color,background-color,transform] duration-150 active:scale-[0.97] ${
              patchOnly
                ? 'bg-[#2B251D] text-[#EDB263]'
                : 'text-[#BBC0C5] hover:text-[#F0EEE9] hover:bg-[#272C31]/80'
            }`}
          >
            <span
              ref={(el) => {
                iconRefs.current['patchOnly'] = el;
              }}
              className="inline-flex items-center justify-center will-change-transform"
            >
              <AppIcon name="layers" size={compact ? 14 : 15} />
            </span>
            <span className="hidden md:inline">仅补片</span>
          </button>

          <div className="hidden lg:flex items-center gap-1.5 px-2 kin-geometry-key">
            <input
              type="range"
              min={20}
              max={100}
              value={patchOpacityPct}
              onChange={(e) => onChangePatchOpacity(Number(e.target.value))}
              aria-label="补片透明度"
              title="调节补片透明度"
              style={{ '--range-pct': `${patchPct.toFixed(1)}%` } as CSSProperties}
              className="kin-range kin-range--patch w-[60px]"
            />
            <span className="font-technical text-[11px] text-[#EDB263] tabular-nums w-[32px]">
              {patchOpacityPct}%
            </span>
          </div>
        </>
      )}

      <span className="w-[1px] h-[18px] bg-[#33393E] mx-1 shrink-0" aria-hidden="true" />

      <button
        ref={(el) => {
          itemRefs.current['reset'] = el;
        }}
        type="button"
        title="复位至三分之四默认观察视角"
        aria-label="复位视角"
        onClick={onResetCamera}
        className={`${btnHeight} ${
          compact ? 'px-[10px]' : 'px-[12px]'
        } rounded-full text-[#BBC0C5] hover:text-[#F0EEE9] hover:bg-[#272C31]/80 inline-flex items-center justify-center gap-1.5 font-label text-[12px] whitespace-nowrap transition-[color,background-color,transform] duration-150 active:scale-[0.97]`}
      >
        <span
          ref={(el) => {
            iconRefs.current['reset'] = el;
          }}
          className="inline-flex items-center justify-center will-change-transform"
        >
          <AppIcon name="center_focus_strong" size={compact ? 15 : 16} />
        </span>
        <span className="hidden sm:inline">复位</span>
      </button>
    </div>
  );
};
