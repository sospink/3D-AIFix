import React from 'react';
import { FileBox } from 'lucide-react';

interface StudioAssetArtworkProps {
  assetId: string;
  variant?: 'damaged' | 'preview' | 'repaired';
  className?: string;
}

/**
 * Consistent studio-lit 3/4 isometric artwork for RE:FORM's validation assets.
 * Matches the live Three.js geometry, matte warm-gray stoneware surface (#D8D4CA),
 * coral defect boundary (#F28F85), and amber repair patch (#EDB263) with soft contact shadow.
 */
export const StudioAssetArtwork: React.FC<StudioAssetArtworkProps> = ({
  assetId,
  variant = 'damaged',
  className = 'w-full h-full',
}) => {
  const showCoral = variant !== 'repaired';
  const showPatch = variant === 'preview' || variant === 'repaired';
  const patchOpacity = variant === 'repaired' ? 0.92 : 0.62;
  const uid = `${assetId}-${variant}`;
  if (!['HOLDER-002', 'LID-001', 'WEIGHT-003', 'CONTROL-004'].includes(assetId)) {
    return <div className={`${className} flex flex-col items-center justify-center gap-sm text-text-muted`}>
      <FileBox size={36} /><span className="text-caption">本地文件 · 打开查看真实模型</span>
    </div>;
  }

  if (assetId === 'LID-001') {
    return (
      <svg viewBox="0 0 280 200" fill="none" className={className} aria-hidden="true">
        <defs>
          <radialGradient id={`shadow-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#050607" stopOpacity="0.82" />
            <stop offset="68%" stopColor="#090B0D" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#090B0D" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`lidTop-${uid}`} x1="56" y1="74" x2="224" y2="146" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#DCD7CD" />
            <stop offset="55%" stopColor="#C8C3B9" />
            <stop offset="100%" stopColor="#ABA69C" />
          </linearGradient>
          <linearGradient id={`lidSide-${uid}`} x1="54" y1="112" x2="174" y2="164" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#9A958C" />
            <stop offset="100%" stopColor="#7C7870" />
          </linearGradient>
        </defs>

        <ellipse cx="140" cy="148" rx="94" ry="26" fill={`url(#shadow-${uid})`} />

        {/* Extruded lid side wall */}
        <path
          d="M52 106 L142 152 L176 135 L176 146 L142 163 L52 117 Z"
          fill={`url(#lidSide-${uid})`}
        />
        <path
          d="M176 135 L186 112 L222 98 L222 108 L186 122 L176 146 Z"
          fill="#8A857C"
        />

        {/* Top plate with chipped right-front corner */}
        <path
          d="M52 106 L144 58 L222 98 L186 112 L176 135 L142 152 Z"
          fill={`url(#lidTop-${uid})`}
          stroke="#E6E2D8"
          strokeOpacity="0.35"
          strokeWidth="0.8"
        />
        {/* Inner structural recess */}
        <path
          d="M80 105 L144 72 L195 98 L142 126 Z"
          fill="#B6B1A7"
          stroke="#959086"
          strokeWidth="0.9"
        />

        {/* Amber repair patch for chipped corner */}
        {showPatch && (
          <>
            <path
              d="M222 98 L234 104 L176 135 L186 112 Z"
              fill="#EDB263"
              fillOpacity={patchOpacity}
              stroke="#F7CA8A"
              strokeWidth="0.9"
            />
            <path
              d="M234 104 L234 114 L176 146 L176 135 Z"
              fill="#C98A3A"
              fillOpacity={patchOpacity}
            />
          </>
        )}

        {/* Coral defect boundary B-01 */}
        {showCoral && (
          <path
            d="M222 98 L186 112 L176 135"
            stroke="#F28F85"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
    );
  }

  if (assetId === 'WEIGHT-003') {
    return (
      <svg viewBox="0 0 280 200" fill="none" className={className} aria-hidden="true">
        <defs>
          <radialGradient id={`shadow-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#050607" stopOpacity="0.85" />
            <stop offset="68%" stopColor="#090B0D" stopOpacity="0.3" />
            <stop offset="100%" stopColor="#090B0D" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`dome-${uid}`} cx="38%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#E4DFD5" />
            <stop offset="55%" stopColor="#C4BFB5" />
            <stop offset="100%" stopColor="#8A857C" />
          </radialGradient>
        </defs>

        <ellipse cx="140" cy="154" rx="82" ry="22" fill={`url(#shadow-${uid})`} />

        {/* Base plinth */}
        <path
          d="M72 132 C72 146 102 156 140 156 C178 156 208 146 208 132 L208 143 C208 157 178 167 140 167 C102 167 72 157 72 143 Z"
          fill="#8E8980"
        />

        {/* Elliptical dome body with chipped right shoulder */}
        <path
          d="M72 132 C72 78 102 52 140 52 C164 52 183 62 195 79 L167 101 L206 122 C207 125 208 129 208 132 C208 146 178 156 140 156 C102 156 72 146 72 132 Z"
          fill={`url(#dome-${uid})`}
        />
        {/* Fracture cross-section */}
        <path
          d="M195 79 L167 101 L206 122 C196 116 184 109 175 101 C182 93 189 86 195 79 Z"
          fill="#928C81"
        />

        {/* Subtle symmetry plane reference line */}
        <path
          d="M140 52 C140 90 140 124 140 156"
          stroke="#8BC7E8"
          strokeOpacity="0.28"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {showPatch && (
          <path
            d="M195 79 C203 91 208 106 206 122 L167 101 Z"
            fill="#EDB263"
            fillOpacity={patchOpacity}
            stroke="#F7CA8A"
            strokeWidth="0.9"
          />
        )}

        {showCoral && (
          <path
            d="M195 79 L167 101 L206 122"
            stroke="#F28F85"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
    );
  }

  if (assetId === 'CONTROL-004') {
    return (
      <svg viewBox="0 0 280 200" fill="none" className={className} aria-hidden="true">
        <defs>
          <radialGradient id={`shadow-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#050607" stopOpacity="0.85" />
            <stop offset="70%" stopColor="#090B0D" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#090B0D" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`blockL-${uid}`} x1="70" y1="62" x2="140" y2="152" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#DCD7CD" />
            <stop offset="100%" stopColor="#9C978E" />
          </linearGradient>
        </defs>

        <ellipse cx="140" cy="156" rx="86" ry="22" fill={`url(#shadow-${uid})`} />

        {/* Asymmetric base plinth */}
        <path d="M68 134 L142 158 L214 132 L144 108 Z" fill="#A9A49B" />
        <path d="M68 134 L142 158 L142 169 L68 145 Z" fill="#817C74" />
        <path d="M142 158 L214 132 L214 143 L142 169 Z" fill="#6F6B64" />

        {/* Tall left block */}
        <path d="M74 74 L132 56 L160 66 L102 84 Z" fill="#E0DBD1" />
        <path d="M74 74 L102 84 L102 145 L74 135 Z" fill={`url(#blockL-${uid})`} />
        <path d="M102 84 L160 66 L160 128 L102 145 Z" fill="#AAA59B" />

        {/* Shorter sloped right wing (true asymmetric feature) */}
        <path d="M146 104 L196 92 L208 130 L158 146 Z" fill="#9A958B" />

        {/* Misaligned symmetric patch illustrating shape rejection */}
        <path
          d="M146 72 L202 58 L202 126 L146 142 Z"
          fill="#EDB263"
          fillOpacity={variant === 'repaired' ? 0.85 : 0.45}
          stroke="#F28F85"
          strokeWidth="1.6"
          strokeDasharray="4 3"
        />
      </svg>
    );
  }

  // Hero Asset: HOLDER-002 (Thick-walled matte ceramic pen holder, Ø56 × H80 mm)
  return (
    <svg viewBox="0 0 280 200" fill="none" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={`shadow-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#040506" stopOpacity="0.9" />
          <stop offset="58%" stopColor="#080A0C" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#080A0C" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`cylBody-${uid}`} x1="88" y1="100" x2="192" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8E8980" />
          <stop offset="32%" stopColor="#D6D1C7" />
          <stop offset="68%" stopColor="#C4BFB5" />
          <stop offset="100%" stopColor="#9B968C" />
        </linearGradient>
        <linearGradient id={`cavity-${uid}`} x1="140" y1="40" x2="140" y2="95" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6F6A62" />
          <stop offset="100%" stopColor="#3B3833" />
        </linearGradient>
        <linearGradient id={`patchGrad-${uid}`} x1="142" y1="54" x2="192" y2="92" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F5C47C" />
          <stop offset="100%" stopColor="#D7913A" />
        </linearGradient>
      </defs>

      {/* Directional studio cast shadow + tight AO contact shadow */}
      <ellipse cx="131" cy="161" rx="68" ry="18" fill={`url(#shadow-${uid})`} />
      <ellipse cx="140" cy="162" rx="54" ry="14" fill="#050607" fillOpacity="0.62" />

      {/* Outer matte stoneware cylinder body */}
      <path
        d="M88 52 L88 151 C88 163 111.3 171 140 171 C168.7 171 192 163 192 151 L192 52 C192 63 168.7 71 140 71 C111.3 71 88 63 88 52 Z"
        fill={`url(#cylBody-${uid})`}
      />

      {/* Subtle bottom chamfered base ring */}
      <path
        d="M91 154 C97 164 117 170 140 170 C163 170 183 164 189 154"
        stroke="#6D6961"
        strokeOpacity="0.65"
        strokeWidth="1.2"
      />

      {/* Thick ceramic top rim & deep hollow natural opening O-01 */}
      <ellipse cx="140" cy="52" rx="52" ry="18.5" fill="#DBD6CC" />
      <ellipse cx="140" cy="52.4" rx="40.5" ry="13.2" fill={`url(#cavity-${uid})`} />
      {/* Inner cavity rim highlight */}
      <path
        d="M101 51 C104 44 121 39.5 140 39.5 C159 39.5 176 44 179 51"
        stroke="#A49F96"
        strokeOpacity="0.55"
        strokeWidth="1"
      />

      {/* Local side-wall chipped defect cutout revealing inner wall & ceramic cross-section */}
      <path
        d="M138 70.8 C145 89 154 99 164 95 C171 92 176 96.5 181 89.5 C185.5 83 189 70 191.5 56.5 C179 65.5 159.5 70.8 138 70.8 Z"
        fill="#4E4A44"
      />
      {/* Exposed fractured ceramic wall thickness bevel */}
      <path
        d="M138 70.8 C145 89 154 99 164 95 C171 92 176 96.5 181 89.5 C185.5 83 189 70 191.5 56.5 L186.5 59.5 C184 71.5 180.5 81.5 176.5 87 C172 93 167 89 160.5 91.8 C152 95.2 145.5 86 140.5 70.8 Z"
        fill="#A8A196"
      />

      {/* Amber complementary patch (plan preview or candidate) */}
      {showPatch && (
        <path
          d="M138 70.8 C145 89 154 99 164 95 C171 92 176 96.5 181 89.5 C185.5 83 189 70 191.5 56.5 C179 65.5 159.5 70.8 138 70.8 Z"
          fill={`url(#patchGrad-${uid})`}
          fillOpacity={patchOpacity}
          stroke="#F7CA8A"
          strokeOpacity={0.85}
          strokeWidth="1"
        />
      )}

      {/* Crisp coral boundary contour B-01 */}
      {showCoral && (
        <path
          d="M138 70.8 C145 89 154 99 164 95 C171 92 176 96.5 181 89.5 C185.5 83 189 70 191.5 56.5"
          stroke="#F28F85"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
};
