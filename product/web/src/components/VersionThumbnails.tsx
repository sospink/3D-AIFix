import React from 'react';
import { VersionTrackNodeId } from '../three/viewportMath';

interface VersionThumbnailProps {
  assetId: string;
  variant: VersionTrackNodeId | 'adopted';
  active?: boolean;
  realFile?: boolean;
  previewUrl?: string;
  formatLabel?: string;
}

/**
 * Clean studio-lit isometric/3-4 miniature model thumbnails for the bottom
 * creative-software Version Track, accurately differentiating raw scan, marked
 * input boundary, translucent amber plan preview, and fitted candidate.
 */
export const VersionThumbnail: React.FC<VersionThumbnailProps> = ({
  assetId,
  variant,
  active = false,
  realFile = false,
  previewUrl,
  formatLabel = '3D',
}) => {
  if (realFile) return previewUrl ? (
    <img src={previewUrl} alt="当前文件实际模型预览" width={44} height={34}
      className="shrink-0 rounded-[3px] bg-[#131618] object-cover" />
  ) : (
    <span aria-label={formatLabel === '方案' ? '结构化方案，没有几何预览' : '模型缩略图尚未载入'} className="w-[44px] h-[34px] shrink-0 rounded-[3px] bg-[#131618] border border-[#2B3136] inline-flex items-center justify-center font-technical text-[10px] text-[#929CA5]">
      {formatLabel.toUpperCase()}
    </span>
  );
  const showCoral = variant === 'v02' || variant === 'p03';
  const showTranslucentPatch = variant === 'p03';
  const showSolidPatch = variant === 'v03' || variant === 'adopted';

  if (assetId === 'LID-001') {
    return (
      <svg
        width="44"
        height="34"
        viewBox="0 0 44 34"
        fill="none"
        className="shrink-0 rounded-[3px] bg-[#131618]"
        aria-hidden="true"
      >
        <ellipse cx="22" cy="26" rx="15" ry="4" fill="#080A0B" fillOpacity="0.7" />
        <path
          d="M7 18 L22 10 L35 16 L28 19 L29 22 L22 26 L7 18 Z"
          fill="#C9C4BA"
          stroke={active ? '#EFECE6' : '#8A877F'}
          strokeWidth="0.6"
        />
        {(showTranslucentPatch || showSolidPatch) && (
          <path
            d="M35 16 L37 17 L29 22 L28 19 Z"
            fill="#EDB263"
            fillOpacity={showSolidPatch ? 0.92 : 0.56}
          />
        )}
        {showCoral && (
          <path d="M35 16 L28 19 L29 22" stroke="#F28F85" strokeWidth="1.2" strokeLinecap="round" />
        )}
      </svg>
    );
  }

  if (assetId === 'WEIGHT-003') {
    return (
      <svg
        width="44"
        height="34"
        viewBox="0 0 44 34"
        fill="none"
        className="shrink-0 rounded-[3px] bg-[#131618]"
        aria-hidden="true"
      >
        <ellipse cx="22" cy="27" rx="14" ry="3.5" fill="#080A0B" fillOpacity="0.75" />
        <path
          d="M10 24 C10 13 15 9 22 9 C26 9 29 10.5 31 13 L26 17 L33 20 C33.5 21.5 34 23 34 24 C34 26 28.5 27.5 22 27.5 C15.5 27.5 10 26 10 24 Z"
          fill="#CAC5BB"
        />
        {(showTranslucentPatch || showSolidPatch) && (
          <path
            d="M31 13 C32.5 15 33.2 17.5 33 20 L26 17 Z"
            fill="#EDB263"
            fillOpacity={showSolidPatch ? 0.92 : 0.56}
          />
        )}
        {showCoral && (
          <path d="M31 13 L26 17 L33 20" stroke="#F28F85" strokeWidth="1.15" strokeLinecap="round" />
        )}
      </svg>
    );
  }

  // Default hero miniature: HOLDER-002 thick-walled ceramic pen holder
  return (
    <svg
      width="44"
      height="34"
      viewBox="0 0 44 34"
      fill="none"
      className="shrink-0 rounded-[3px] bg-[#131618]"
      aria-hidden="true"
    >
      {/* Subtle contact shadow */}
      <ellipse cx="22" cy="28.5" rx="12" ry="3" fill="#07090A" fillOpacity="0.82" />
      {/* Cylinder body */}
      <path
        d="M12.5 9.5 L12.5 26 C12.5 28.2 16.8 29.6 22 29.6 C27.2 29.6 31.5 28.2 31.5 26 L31.5 9.5 C31.5 11.4 27.2 12.8 22 12.8 C16.8 12.8 12.5 11.4 12.5 9.5 Z"
        fill="url(#miniStoneGrad)"
      />
      {/* Top hollow rim ellipse */}
      <ellipse cx="22" cy="9.5" rx="9.5" ry="3.3" fill="#D7D2C8" />
      <ellipse cx="22" cy="9.6" rx="7.2" ry="2.2" fill="#5D5952" />

      {/* Chipped defect cutout on front-right rim */}
      <path
        d="M21 12.6 C22.5 16.4 24.3 18.6 26.2 17.8 C27.5 17.2 28.4 18.4 29.2 17.2 C30.1 15.8 30.8 13.1 31.3 10.6 C28.8 12.1 25.2 12.8 21 12.6 Z"
        fill="#4A4742"
      />

      {/* Translucent or solid amber patch filling the notch */}
      {(showTranslucentPatch || showSolidPatch) && (
        <path
          d="M21 12.6 C22.5 16.4 24.3 18.6 26.2 17.8 C27.5 17.2 28.4 18.4 29.2 17.2 C30.1 15.8 30.8 13.1 31.3 10.6 C28.8 12.1 25.2 12.8 21 12.6 Z"
          fill="#EDB263"
          fillOpacity={showSolidPatch ? 0.92 : 0.6}
        />
      )}

      {/* Crisp coral boundary line B-01 */}
      {showCoral && (
        <path
          d="M21 12.6 C22.5 16.4 24.3 18.6 26.2 17.8 C27.5 17.2 28.4 18.4 29.2 17.2 C30.1 15.8 30.8 13.1 31.3 10.6"
          stroke="#F28F85"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      )}

      <defs>
        <linearGradient id="miniStoneGrad" x1="12.5" y1="18" x2="31.5" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#9B968D" />
          <stop offset="48%" stopColor="#D3CEC4" />
          <stop offset="100%" stopColor="#B8B3A9" />
        </linearGradient>
      </defs>
    </svg>
  );
};
