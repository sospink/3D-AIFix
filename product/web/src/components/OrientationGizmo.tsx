import React, { useState } from 'react';
import { projectAxesFromQuaternion } from '../three/viewportMath';
import type { CameraSnapPreset } from './SpatialViewport3D';

interface OrientationGizmoProps {
  quaternion: [number, number, number, number];
  onSnapPreset?: (preset: CameraSnapPreset) => void;
  compact?: boolean;
}

const AXIS_PRESET: Record<string, { preset: CameraSnapPreset; label: string }> = {
  X: { preset: 'side', label: '侧视 (X)' },
  Y: { preset: 'top', label: '顶视 (Y)' },
  Z: { preset: 'front', label: '正视 (Z)' },
};

export const OrientationGizmo: React.FC<OrientationGizmoProps> = ({
  quaternion,
  onSnapPreset,
  compact = false,
}) => {
  const [hoveredAxis, setHoveredAxis] = useState<string | null>(null);
  const axes = projectAxesFromQuaternion(
    quaternion[0],
    quaternion[1],
    quaternion[2],
    quaternion[3]
  );

  const cx = 32;
  const cy = 32;
  const len = 18;
  const dim = compact ? 'w-[44px] h-[44px]' : 'w-[50px] h-[50px]';

  return (
    <div
      className="inline-flex items-center bg-[#1A1D20]/88 backdrop-blur-sm border border-[#33393E] rounded-full p-[3px] shadow-[0_6px_18px_rgba(0,0,0,0.38)] select-none"
      title={hoveredAxis ? `切换至${AXIS_PRESET[hoveredAxis]?.label ?? '默认视角'}` : 'XYZ 方向指示器（点击轴端点切换视角，点击中心复位）'}
    >
      <button
        type="button"
        onClick={() => onSnapPreset?.('iso')}
        aria-label="XYZ 方向指示器，点击复位视角"
        className={`${dim} flex items-center justify-center rounded-full hover:bg-[#272C31]/70 transition-[background-color,transform] duration-150 active:scale-[0.96]`}
      >
        <svg viewBox="0 0 64 64" className={dim} aria-hidden="true">
          <circle
            cx={cx}
            cy={cy}
            r="26"
            fill="#141617"
            fillOpacity="0.65"
            stroke="#33393E"
            strokeWidth="1"
          />
          {axes.map((ax) => {
            const x2 = cx + ax.x * len;
            const y2 = cy + ax.y * len;
            const lx = cx + ax.x * (len + 7.5);
            const ly = cy + ax.y * (len + 7.5);
            const isHovered = hoveredAxis === ax.axis;
            const opacity = isHovered ? 1 : ax.z < -0.25 ? 0.45 : 0.95;
            const preset = AXIS_PRESET[ax.axis]?.preset;
            return (
              <g
                key={ax.axis}
                opacity={opacity}
                style={{ cursor: preset ? 'pointer' : undefined }}
                onMouseEnter={() => setHoveredAxis(ax.axis)}
                onMouseLeave={() => setHoveredAxis((prev) => (prev === ax.axis ? null : prev))}
                onClick={(event) => {
                  if (!preset || !onSnapPreset) return;
                  event.stopPropagation();
                  onSnapPreset(preset);
                }}
              >
                <line
                  x1={cx}
                  y1={cy}
                  x2={x2}
                  y2={y2}
                  stroke={ax.color}
                  strokeWidth={isHovered ? '2.2' : ax.z >= 0 ? '1.7' : '1.2'}
                  strokeLinecap="round"
                />
                {isHovered && (
                  <circle cx={x2} cy={y2} r="5.5" fill={ax.color} fillOpacity="0.22" />
                )}
                <circle
                  cx={x2}
                  cy={y2}
                  r={isHovered ? '3.1' : ax.z >= 0 ? '2.2' : '1.6'}
                  fill={ax.color}
                />
                <circle cx={lx} cy={ly} r="6.5" fill="transparent" />
                <text
                  x={lx}
                  y={ly + 3}
                  textAnchor="middle"
                  fill={ax.color}
                  fontSize="8.5"
                  fontFamily="SFMono-Regular, Consolas, monospace"
                  fontWeight={isHovered ? '700' : '500'}
                >
                  {ax.axis}
                </text>
              </g>
            );
          })}
          <circle cx={cx} cy={cy} r="2" fill="#929CA5" />
        </svg>
      </button>
    </div>
  );
};
