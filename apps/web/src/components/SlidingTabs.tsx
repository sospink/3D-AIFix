import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { MagneticItem } from './MagneticItem';

export interface SlidingTabItem<T extends string> {
  id: T;
  label: string;
  badge?: string;
  disabled?: boolean;
}

interface SlidingTabsProps<T extends string> {
  items: SlidingTabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  showAmberDot?: boolean;
  fullWidth?: boolean;
}

/**
 * Shared graphite sliding-pill Tabs for in-page panel switching (e.g. Plan / Execute / Check).
 * - Single shared sliding indicator adapts position and width (~300ms subtle spring)
 * - Hover highlight is separate from the active slider and never switches tabs
 * - Supports ArrowLeft, ArrowRight, Home, End keyboard navigation
 */
export function SlidingTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  showAmberDot = true,
  fullWidth = true,
}: SlidingTabsProps<T>) {
  const prefersReducedMotion = useReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [hoveredId, setHoveredId] = useState<T | null>(null);
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });
  const itemsKey = items.map(item => `${item.id}:${item.label}:${!!item.disabled}`).join('|');

  const measure = useCallback(() => {
    const activeEl = tabRefs.current[value];
    if (!activeEl) return;
    const left = activeEl.offsetLeft, width = activeEl.offsetWidth;
    setIndicator(previous => previous.ready && previous.left === left && previous.width === width
      ? previous : { left, width, ready: true });
  }, [value]);

  useLayoutEffect(() => {
    measure();
  }, [measure, itemsKey]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(track);
    return () => ro.disconnect();
  }, [measure]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = items.findIndex((i) => i.id === value);
    if (idx === -1) return;
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % items.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + items.length) % items.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = items.length - 1;
    else return;

    e.preventDefault();
    const direction = e.key === 'ArrowLeft' || e.key === 'End' ? -1 : 1;
    for (let i = 0; items[nextIdx]?.disabled && i < items.length; i++) {
      nextIdx = (nextIdx + direction + items.length) % items.length;
    }
    const nextItem = items[nextIdx];
    if (!nextItem || nextItem.disabled) return;
    onChange(nextItem.id);
    tabRefs.current[nextItem.id]?.focus();
  };

  const trackHeight = size === 'sm' ? 'h-[34px]' : 'h-[38px]';
  const textSize = size === 'sm' ? 'text-[12px]' : 'text-[13px]';

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={`studio-tabs relative ${fullWidth ? 'flex w-full' : 'inline-flex'} items-center ${trackHeight} p-[3px] rounded-full bg-[#141617] border border-[#2B3136] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] select-none`}
    >
      {/* Single Shared Graphite Active Slider */}
      {indicator.ready && (
        <motion.div
          aria-hidden="true"
          initial={false}
          animate={{ x: indicator.left - 3, width: indicator.width }}
          transition={
            prefersReducedMotion
              ? { duration: 0.01 }
              : { type: 'spring', stiffness: 380, damping: 32, mass: 0.8 }
          }
          className="studio-tab-indicator absolute top-[3px] bottom-[3px] left-[3px] rounded-full bg-[#272C31] border border-[#3C434A]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_2px_6px_rgba(0,0,0,0.3)] pointer-events-none"
        />
      )}

      {items.map((item) => {
        const isActive = item.id === value;
        const isHovered = hoveredId === item.id && !isActive;
        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[item.id] = el;
            }}
            type="button"
            role="tab"
            disabled={item.disabled}
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => !item.disabled && onChange(item.id)}
            onMouseEnter={() => setHoveredId(item.id)}
            onMouseLeave={() => setHoveredId(null)}
            className={`relative z-10 disabled:opacity-40 disabled:cursor-not-allowed ${
              fullWidth ? 'flex-1' : 'px-md'
            } h-full rounded-full inline-flex items-center justify-center font-label ${textSize} whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 ${
              isActive
                ? 'text-[#F0EEE9]'
                : 'text-[#929CA5] hover:text-[#D8DCE0]'
            }`}
          >
            {/* Separate subtle local hover pill (never moves active slider) */}
            {isHovered && (
              <span
                aria-hidden="true"
                className="studio-tab-hover absolute inset-0 rounded-full bg-[#202428]/75 pointer-events-none transition-opacity duration-150"
              />
            )}
            <MagneticItem maxOffset={2} className="relative z-10 w-full h-full">
              <span className="inline-flex items-center gap-1.5">
                {showAmberDot && isActive && (
                  <span
                    aria-hidden="true"
                    className="studio-tab-dot w-[5px] h-[5px] rounded-full bg-[#EDB263] shrink-0"
                  />
                )}
                <span>{item.label}</span>
                {item.badge && (
                  <span className="font-technical text-[10px] text-[#929CA5]">{item.badge}</span>
                )}
              </span>
            </MagneticItem>
          </button>
        );
      })}
    </div>
  );
}
