import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-[120] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 flex items-center gap-2.5 rounded-xl border border-rose-400/50 bg-rose-950/95 px-4 py-3 text-xs font-semibold text-rose-100 shadow-2xl backdrop-blur-sm"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-rose-300 animate-pulse" />
      <div className="leading-snug">
        <p className="font-bold text-white">인터넷 연결이 끊어졌습니다 (오프라인)</p>
        <p className="text-[11px] font-normal text-rose-200 mt-0.5">
          연결이 복구되기 전까지 등록·수정·삭제 내용이 서버에 저장되지 않습니다.
        </p>
      </div>
    </div>
  );
};
