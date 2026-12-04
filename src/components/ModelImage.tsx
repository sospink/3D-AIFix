import React, { useState } from 'react';

interface ModelImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export const ModelImage: React.FC<ModelImageProps> = ({
  src,
  alt,
  className = 'w-full h-full object-contain',
  fallbackLabel = '3D 模型预览',
}) => {
  const [hasError, setHasError] = useState(false);

  if (hasError || !src) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-canvas border border-border-subtle rounded-md p-lg text-center gap-sm">
        <svg viewBox="0 0 120 120" className="w-20 h-20 text-observed-geometry" fill="none">
          <ellipse cx="60" cy="28" rx="32" ry="11" stroke="currentColor" strokeWidth="1.5" />
          <path d="M28 28 V92 C28 98 42 103 60 103 C78 103 92 98 92 92 V28" stroke="currentColor" strokeWidth="1.5" />
          <path d="M74 25 L82 40 L92 35" stroke="#F28F85" strokeWidth="1.5" strokeDasharray="3 2" />
        </svg>
        <span className="font-technical text-technical text-text-muted">{fallbackLabel}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
};
