import React, { useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

interface MagneticItemProps {
  children: React.ReactNode;
  maxOffset?: number;
  className?: string;
  disabled?: boolean;
}

/**
 * Restrained magnetic micro-interaction (inspired by React Bits Magnet):
 * Translates ONLY the inner visual layer by at most 2-3px while keeping the
 * clickable hit target 100% stationary. Disabled under prefers-reduced-motion.
 */
export const MagneticItem: React.FC<MagneticItemProps> = ({
  children,
  maxOffset = 2.5,
  className = '',
  disabled = false,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const active = !disabled && !prefersReducedMotion;

  const handleMouseMove = (e: React.MouseEvent<HTMLSpanElement>) => {
    if (!active || !wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const relX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const relY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    setOffset({
      x: Math.max(-maxOffset, Math.min(maxOffset, relX * maxOffset)),
      y: Math.max(-maxOffset, Math.min(maxOffset, relY * maxOffset)),
    });
  };

  const handleMouseLeave = () => {
    if (offset.x !== 0 || offset.y !== 0) {
      setOffset({ x: 0, y: 0 });
    }
  };

  return (
    <span
      ref={wrapperRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`inline-flex items-center justify-center ${className}`}
    >
      <span
        style={{
          transform: active ? `translate3d(${offset.x.toFixed(2)}px, ${offset.y.toFixed(2)}px, 0)` : undefined,
          transition: offset.x === 0 && offset.y === 0
            ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
            : 'transform 90ms ease-out',
        }}
        className="inline-flex items-center justify-center gap-inherit will-change-transform"
      >
        {children}
      </span>
    </span>
  );
};
