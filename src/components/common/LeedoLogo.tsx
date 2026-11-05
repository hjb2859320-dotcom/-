import React, { useState } from 'react';
import { LEEDO_LOGO_BASE64, LEEDO_LOGO_FALLBACK } from '../../constants/logo';

interface LeedoLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showText?: boolean;
  lightText?: boolean;
}

export const LeedoLogo: React.FC<LeedoLogoProps> = ({
  className = '',
  size = 'md',
  showText = true,
  lightText = true,
}) => {
  const [imgSrc, setImgSrc] = useState<string>(LEEDO_LOGO_BASE64);

  const dimensions = {
    sm: 'h-8 w-8',
    md: 'h-9 w-9',
    lg: 'h-14 w-14',
    xl: 'h-20 w-20',
  }[size];

  const rounded = {
    sm: 'rounded-lg',
    md: 'rounded-xl',
    lg: 'rounded-2xl',
    xl: 'rounded-3xl',
  }[size];

  const textSizes = {
    sm: { kr: 'text-sm', en: 'text-[11px]' },
    md: { kr: 'text-base', en: 'text-xs' },
    lg: { kr: 'text-2xl', en: 'text-base' },
    xl: { kr: 'text-3xl', en: 'text-lg' },
  }[size];

  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      {/* Golden Architectural LD Emblem */}
      <div
        className={`relative ${dimensions} ${rounded} shrink-0 bg-[#161f2c] shadow-md ring-1 ring-amber-400/35 flex items-center justify-center overflow-hidden aspect-square`}
      >
        <img
          src={imgSrc}
          alt="LEEDO"
          loading="eager"
          decoding="async"
          onError={() => {
            if (imgSrc !== LEEDO_LOGO_FALLBACK) {
              setImgSrc(LEEDO_LOGO_FALLBACK);
            }
          }}
          className="h-full w-full object-cover select-none pointer-events-none"
        />
      </div>

      {showText && (
        <div className="flex flex-col leading-tight select-none">
          <div className="flex items-center gap-1.5">
            <span
              className={`font-black tracking-tight ${textSizes.kr} ${
                lightText ? 'text-white' : 'text-slate-900'
              }`}
            >
              이도
            </span>
            <span className={`font-black tracking-wider text-amber-400 ${textSizes.en}`}>
              LEEDO
            </span>
          </div>
          <span className="text-[10px] font-medium text-slate-400 tracking-tight">
            이도 업무포털
          </span>
        </div>
      )}
    </div>
  );
};
