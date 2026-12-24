import React, { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { getLoungeMediaDataUrl, isLoungeMediaRef } from '../../services/vamosLounge';

interface LoungeMediaImageProps {
  src: string;
  alt: string;
  className?: string;
  onClick?: (resolvedUrl: string) => void;
}

export const LoungeMediaImage: React.FC<LoungeMediaImageProps> = ({
  src,
  alt,
  className = '',
  onClick,
}) => {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() =>
    isLoungeMediaRef(src) ? null : src
  );
  const [loading, setLoading] = useState<boolean>(() => isLoungeMediaRef(src));
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setError(false);

    if (!isLoungeMediaRef(src)) {
      setResolvedUrl(src);
      setLoading(false);
      return;
    }

    setLoading(true);
    setResolvedUrl(null);
    getLoungeMediaDataUrl(src)
      .then((dataUrl) => {
        if (!cancelled) {
          setResolvedUrl(dataUrl);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(true);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [src]);

  if (loading) {
    return (
      <div
        className={`flex items-center justify-center bg-slate-100 text-slate-300 animate-pulse ${className}`}
        aria-label="이미지 불러오는 중"
      >
        <ImageIcon className="h-6 w-6" />
      </div>
    );
  }

  if (error || !resolvedUrl) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-400 ${className}`}
      >
        <ImageIcon className="h-5 w-5" />
        <span className="text-[11px]">이미지를 불러올 수 없습니다</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setError(true)}
      onClick={onClick ? () => onClick(resolvedUrl) : undefined}
      className={className}
    />
  );
};
