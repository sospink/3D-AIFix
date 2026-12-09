import React, { useRef } from 'react';
import { useReducedMotion } from 'motion/react';
import { Asset, AssetStatus, ScreenId } from '../types';
import { AppIcon, IconName } from './AppIcon';
import { StudioAssetArtwork } from './StudioAssetArtwork';

interface AssetShowcaseCardProps {
  asset: Pick<Asset, 'id' | 'name' | 'status' | 'sourceType' | 'version' | 'dimensionsSummary' | 'statusLabel' | 'targetScreen' | 'actionLabel'>;
  onSelectAssetAndNavigate: (assetId: string, screen: ScreenId) => void;
  artwork?: React.ReactNode;
}

const STATUS_META: Record<
  AssetStatus,
  { icon: IconName; colorClass: string; bgClass: string }
> = {
  plan_pending: {
    icon: 'auto_fix_high',
    colorClass: 'text-[#EDB263]',
    bgClass: 'bg-[#342B20]/60',
  },
  review_pending: {
    icon: 'check_circle',
    colorClass: 'text-[#85D4AE]',
    bgClass: 'bg-[#1D2D26]/70',
  },
  boundary_pending: {
    icon: 'analytics',
    colorClass: 'text-[#F3C677]',
    bgClass: 'bg-[#2E271B]/70',
  },
  rejected: {
    icon: 'cancel',
    colorClass: 'text-[#F28F85]',
    bgClass: 'bg-[#301E1D]/70',
  },
  archived: {
    icon: 'inventory_2',
    colorClass: 'text-[#85D4AE]',
    bgClass: 'bg-[#1D2D26]/70',
  },
  running: {
    icon: 'autorenew',
    colorClass: 'text-[#EDB263]',
    bgClass: 'bg-[#342B20]/60',
  },
};

/**
 * Editorial Asset Showcase Card for S04 Assets Library:
 * - Restrained Spotlight Card localized glow (subtle radial light, never full-screen neon)
 * - Restrained Tilted Card depth: max 3px lift and <= 1.8deg thumbnail tilt on hover (disabled on reduced motion)
 * - Weakened borders, large consistent 3/4 model preview, clear source badge (synthetic vs real scan)
 */
export const AssetShowcaseCard: React.FC<AssetShowcaseCardProps> = ({
  asset,
  onSelectAssetAndNavigate,
  artwork,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const cardRef = useRef<HTMLElement>(null);
  const spotlightRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const rectRef = useRef<DOMRect | null>(null);

  const statusMeta = STATUS_META[asset.status];
  const previewVariant =
    asset.status === 'review_pending' || asset.status === 'archived'
      ? 'repaired'
      : asset.status === 'plan_pending'
      ? 'preview'
      : 'damaged';

  const handleMouseEnter = () => {
    if (!cardRef.current) return;
    rectRef.current = cardRef.current.getBoundingClientRect();
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    if (!cardRef.current) return;
    const rect = rectRef.current ?? cardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (spotlightRef.current) {
      spotlightRef.current.style.opacity = '1';
      spotlightRef.current.style.background = `radial-gradient(280px circle at ${x.toFixed(1)}px ${y.toFixed(1)}px, rgba(var(--spotlight-rgb, 237, 178, 99), 0.075), transparent 72%)`;
    }

    if (!prefersReducedMotion && tiltRef.current && rect.width > 0 && rect.height > 0) {
      const nx = (x / rect.width - 0.5) * 2; // -1..1
      const ny = (y / rect.height - 0.5) * 2; // -1..1
      // Strictly cap tilt at <= 1.8 deg
      const rx = -ny * 1.8;
      const ry = nx * 1.8;
      tiltRef.current.style.transition = 'transform 80ms ease-out';
      tiltRef.current.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
    }
  };

  const handleMouseLeave = () => {
    rectRef.current = null;
    if (spotlightRef.current) {
      spotlightRef.current.style.opacity = '0';
    }
    if (tiltRef.current) {
      tiltRef.current.style.transition = 'transform 260ms cubic-bezier(0.23, 1, 0.32, 1)';
      tiltRef.current.style.transform = 'rotateX(0deg) rotateY(0deg)';
    }
  };

  const isRealScan = asset.sourceType === '真实扫描';

  return (
    <article
      ref={cardRef}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="kin-asset-card group relative rounded-[10px] bg-[#1A1D20] border border-[#262B30] hover:border-[#394047] transition-[transform,border-color,box-shadow] duration-200 ease-out hover:-translate-y-[3px] hover:shadow-[0_14px_30px_rgba(0,0,0,0.36)] overflow-hidden flex flex-col"
    >
      {/* Subtle Localized Pointer Spotlight (Restrained Spotlight Card) */}
      <div
        ref={spotlightRef}
        aria-hidden="true"
        style={{ opacity: 0 }}
        className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-200"
      />

      {/* Large Unified 3/4 Model Thumbnail Stage */}
      <button
        type="button"
        onClick={() => onSelectAssetAndNavigate(asset.id, 's08')}
        className="kin-asset-artwork relative h-[228px] w-full bg-[#15181A] flex items-center justify-center p-md text-left cursor-pointer overflow-hidden"
        style={{ perspective: '900px' }}
      >
        {/* Subtle studio radial ambient backdrop */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(255,255,255,0.035),transparent_68%)] pointer-events-none"
        />

        {/* Tilted Model Artwork Layer (<= 1.8deg) */}
        <div
          ref={tiltRef}
          className="w-full h-full flex items-center justify-center will-change-transform"
        >
          {artwork ?? <StudioAssetArtwork
            assetId={asset.id}
            variant={previewVariant}
            className="w-[230px] h-[176px] object-contain"
          />}
        </div>

        {/* Source Authenticity Badge (Synthetic Validation vs Real Scan) */}
        <span
          className={`kin-source-chip absolute top-md left-md z-20 px-2.5 py-[3px] rounded-full border font-caption text-[11px] backdrop-blur-sm ${
            isRealScan
              ? 'bg-[#1B2521]/85 border-[#85D4AE]/30 text-[#85D4AE]'
              : 'bg-[#1A2026]/85 border-[#8BC7E8]/28 text-[#8BC7E8]'
          }`}
        >
          {asset.sourceType}
        </span>

        {/* Compact Version Pill */}
        <span className="kin-version-chip absolute top-md right-md z-20 px-2 py-[2px] rounded-full bg-[#141617]/85 border border-[#2C3237] font-technical text-[11px] text-[#BBC0C5] tabular-nums">
          {asset.version}
        </span>
      </button>

      {/* Clean Minimal Metadata & Action Footer */}
      <div className="kin-card-footer relative z-20 px-lg py-md flex flex-col gap-sm flex-1 justify-between bg-[#1A1D20]">
        <div className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-sm">
            <h2 className="font-heading text-[15px] font-semibold text-[#F0EEE9] truncate">
              {asset.name}
            </h2>
            <span className="font-technical text-[11px] text-[#929CA5] shrink-0" title={asset.id}>{asset.id.length > 16 ? asset.id.slice(0, 8) : asset.id}</span>
          </div>
          <div className="font-technical text-[12px] text-[#929CA5] tabular-nums truncate">
            {asset.dimensionsSummary}
          </div>
        </div>

        <div className="flex items-center justify-between pt-sm border-t border-[#262B30] gap-sm">
          <span
            className={`kin-status-chip inline-flex items-center gap-1.5 px-2 py-[3px] rounded-full font-caption text-[11.5px] ${statusMeta.bgClass} ${statusMeta.colorClass}`}
          >
            <AppIcon name={statusMeta.icon} size={13} />
            <span className="whitespace-nowrap">{asset.statusLabel}</span>
          </span>

          <div className="flex items-center gap-xs shrink-0">
            <button
              type="button"
              onClick={() => onSelectAssetAndNavigate(asset.id, asset.targetScreen)}
              className="kin-button-secondary h-[30px] px-sm rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] text-[#F0EEE9] border border-[#33393E] hover:border-[#4A535C] font-label text-[12px] whitespace-nowrap transition-[color,background-color,transform] duration-150 active:scale-[0.97]"
            >
              {asset.actionLabel}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};
