import React from 'react';
import { projectAxesFromQuaternion } from '../three/viewportMath';

interface OrientationGizmoProps {
  quaternion: [number, number, number, number];
  onSnapPreset?: (preset: 'iso' | 'front' | 'top') => void;
}

export const OrientationGizmo: React.FC<OrientationGizmoProps> = ({
  quaternion,
  onSnapPreset,
}) => {
  const axes = projectAxesFromQuaternion(
    quaternion[0],
    quaternion[1],
    quaternion[2],
    quaternion[3]
  );

  const cx = 32;
  const cy = 32;
  const len = 18;

  return (
    <div
      className="flex items-center gap-xs bg-[#1C1F21]/90 border border-border-subtle rounded-sm px-xs py-xs select-none"
      title="三维方向指示器（点击复位至三分之四视角）"
    >
      <button
        type="button"
        onClick={() => onSnapPreset?.('iso')}
        aria-label="XYZ 方向指示器，点击复位视角"
        className="w-[56px] h-[56px] flex items-center justify-center rounded-xs hover:bg-surface-hover/60 transition-colors duration-state-change"
      >
        <svg viewBox="0 0 64 64" className="w-[56px] h-[56px]" aria-hidden="true">
          <circle
            cx={cx}
            cy={cy}
            r="26"
            fill="#141617"
            fillOpacity="0.6"
            stroke="#33393E"
            strokeWidth="1"
          />
          {axes.map((ax) => {
            const x2 = cx + ax.x * len;
            const y2 = cy + ax.y * len;
            const lx = cx + ax.x * (len + 7.5);
            const ly = cy + ax.y * (len + 7.5);
            const opacity = ax.z < -0.25 ? 0.45 : 0.95;
            return (
              <g key={ax.axis} opacity={opacity}>
                <line
                  x1={cx}
                  y1={cy}
                  x2={x2}
                  y2={y2}
                  stroke={ax.color}
                  strokeWidth={ax.z >= 0 ? '1.7' : '1.2'}
                  strokeLinecap="round"
                />
                <circle cx={x2} cy={y2} r={ax.z >= 0 ? '2.2' : '1.6'} fill={ax.color} />
                <text
                  x={lx}
                  y={ly + 3}
                  textAnchor="middle"
                  fill={ax.color}
                  fontSize="8.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="500"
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
