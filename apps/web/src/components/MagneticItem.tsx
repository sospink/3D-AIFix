import React, { useRef } from 'react';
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
 * clickable hit target 100% stationary. Updates transform imperatively so
 * pointer movement causes zero React re-renders. Disabled under prefers-reduced-motion.
 */
export const MagneticItem: React.FC<MagneticItemProps> = ({
  children,
  maxOffset = 2.5,
  className = '',
  disabled = false,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const rectRef = useRef<DOMRect | null>(null);

  const active = !disabled && !prefersReducedMotion;

  const handleMouseEnter = () => {
    if (!active || !wrapperRef.current) return;
    rectRef.current = wrapperRef.current.getBoundingClientRect();
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLSpanElement>) => {
    if (!active || !wrapperRef.current || !innerRef.current) return;
    const rect = rectRef.current ?? wrapperRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const relX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const relY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    const x = Math.max(-maxOffset, Math.min(maxOffset, relX * maxOffset));
    const y = Math.max(-maxOffset, Math.min(maxOffset, relY * maxOffset));
    innerRef.current.style.transition = 'transform 90ms ease-out';
    innerRef.current.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
  };

  const handleMouseLeave = () => {
    rectRef.current = null;
    if (!innerRef.current) return;
    innerRef.current.style.transition = 'transform 220ms cubic-bezier(0.23, 1, 0.32, 1)';
    innerRef.current.style.transform = 'translate3d(0px, 0px, 0)';
  };

  return (
    <span
      ref={wrapperRef}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`inline-flex items-center justify-center ${className}`}
    >
      <span
        ref={innerRef}
        className="inline-flex items-center justify-center gap-inherit will-change-transform"
      >
        {children}
      </span>
    </span>
  );
};
