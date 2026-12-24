import React from 'react';

const VAMOS_LOGO_WEBP = '/assets/vamos-logo-256.webp';
const VAMOS_LOGO_PNG = '/assets/vamos-logo-256.png';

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
    sm: { en: 'text-sm' },
    md: { en: 'text-base' },
    lg: { en: 'text-2xl' },
    xl: { en: 'text-3xl' },
  }[size];

  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      {/* Official VAMOS Emblem */}
      <div
        className={`relative ${dimensions} ${rounded} shrink-0 bg-[#161f2c] shadow-md ring-1 ring-amber-400/35 flex items-center justify-center overflow-hidden aspect-square p-0.5`}
      >
        <picture className="h-full w-full flex items-center justify-center">
          <source srcSet={VAMOS_LOGO_WEBP} type="image/webp" />
          <img
            src={VAMOS_LOGO_PNG}
            alt="VAMOS"
            width={256}
            height={256}
            loading="eager"
            decoding="async"
            className="h-full w-full object-contain select-none pointer-events-none"
          />
        </picture>
      </div>

      {showText && (
        <div className="flex flex-col leading-tight select-none">
          <span
            className={`font-black tracking-wider ${textSizes.en} ${
              lightText ? 'text-white' : 'text-slate-900'
            }`}
          >
            VAMOS
          </span>
          <span className="text-[10px] font-medium text-slate-400 tracking-tight">
            VAMOS 업무포털
          </span>
        </div>
      )}
    </div>
  );
};
