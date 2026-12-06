import React, { useRef, useState } from 'react';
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
 * - Proximity magnification capped strictly at 1.12x on inner icon only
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
  const [pointerX, setPointerX] = useState<number | null>(null);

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

  const getProximityScale = (id: string): number => {
    if (prefersReducedMotion || pointerX === null) return 1;
    const btn = itemRefs.current[id];
    if (!btn) return 1;
    const rect = btn.getBoundingClientRect();
    const center = rect.left + rect.width / 2;
    const dist = Math.abs(pointerX - center);
    const radius = 92;
    if (dist >= radius) return 1;
    const influence = Math.cos((dist / radius) * (Math.PI / 2));
    // Strictly cap magnification at 1.12x
    return 1 + 0.12 * influence;
  };

  const btnHeight = compact ? 'h-[32px]' : 'h-[36px]';

  return (
    <div
      ref={dockRef}
      role="toolbar"
      aria-label="三维视口工具栏"
      onMouseMove={(e) => setPointerX(e.clientX)}
      onMouseLeave={() => setPointerX(null)}
      className={`pointer-events-auto dock-surface-craft rounded-full ${
        compact ? 'px-[5px] py-[4px]' : 'px-[6px] py-[5px]'
      } flex items-center gap-[2px] shrink-0 select-none`}
    >
      {primaryTools.map((tool) => {
        const iconScale = getProximityScale(tool.id);
        return (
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
            } rounded-full inline-flex items-center justify-center gap-1.5 font-label text-[12px] whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 disabled:opacity-40 disabled:cursor-not-allowed ${
              tool.active
                ? 'bg-[#2B251D] text-[#EDB263] shadow-[inset_0_1px_0_rgba(237,178,99,0.22)]'
                : 'text-[#BBC0C5] hover:text-[#F0EEE9] hover:bg-[#272C31]/80'
            }`}
          >
            <span
              style={{
                transform: `scale(${iconScale.toFixed(3)})`,
                transition: 'transform 120ms ease-out',
              }}
              className="inline-flex items-center justify-center will-change-transform"
            >
              <AppIcon name={tool.icon} size={compact ? 15 : 16} />
            </span>
            <span className="hidden sm:inline">{tool.label}</span>
          </button>
        );
      })}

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
            className={`${btnHeight} px-[10px] rounded-full inline-flex items-center justify-center gap-1.5 font-label text-[12px] whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 ${
              patchOnly
                ? 'bg-[#2B251D] text-[#EDB263]'
                : 'text-[#BBC0C5] hover:text-[#F0EEE9] hover:bg-[#272C31]/80'
            }`}
          >
            <span
              style={{
                transform: `scale(${getProximityScale('patchOnly').toFixed(3)})`,
                transition: 'transform 120ms ease-out',
              }}
              className="inline-flex items-center justify-center will-change-transform"
            >
              <AppIcon name="layers" size={compact ? 14 : 15} />
            </span>
            <span className="hidden md:inline">仅补片</span>
          </button>

          <div className="hidden lg:flex items-center gap-1.5 px-2">
            <input
              type="range"
              min={20}
              max={100}
              value={patchOpacityPct}
              onChange={(e) => onChangePatchOpacity(Number(e.target.value))}
              aria-label="补片透明度"
              title="调节补片透明度"
              className="w-[52px] accent-[#EDB263] cursor-pointer"
            />
            <span className="font-technical text-[11px] text-[#EDB263] tabular-nums w-[30px]">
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
        } rounded-full text-[#BBC0C5] hover:text-[#F0EEE9] hover:bg-[#272C31]/80 inline-flex items-center justify-center gap-1.5 font-label text-[12px] whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80`}
      >
        <span
          style={{
            transform: `scale(${getProximityScale('reset').toFixed(3)})`,
            transition: 'transform 120ms ease-out',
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
