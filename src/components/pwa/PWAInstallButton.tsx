import React, { useState } from 'react';
import { Download, Share, PlusSquare, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'login';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'sidebar' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Hide automatically when already running as an installed standalone app
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop install flow
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          variant === 'login'
            ? 'mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-all cursor-pointer'
            : 'flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/25 transition-colors cursor-pointer'
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>앱으로 설치하기 (VAMOS)</span>
      </button>
    );
  }

  // iOS Safari guided installation flow (beforeinstallprompt is unsupported on WebKit)
  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'login'
              ? 'mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-all cursor-pointer'
              : 'flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/25 transition-colors cursor-pointer'
          }
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
          <span>홈 화면에 앱 추가 안내</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0F1E36] p-5 text-white shadow-2xl">
              <div className="flex items-center justify-between pb-3 border-b border-slate-700/80">
                <div className="flex items-center gap-2">
                  <img
                    src="/apple-touch-icon.png"
                    alt="VAMOS"
                    className="h-8 w-8 rounded-lg ring-1 ring-amber-400/40"
                  />
                  <div>
                    <h3 className="text-sm font-bold text-white">VAMOS INSIDE 앱 설치</h3>
                    <p className="text-[11px] text-slate-400">iPhone / iPad (Safari)</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="닫기"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <ol className="mt-4 space-y-3 text-xs text-slate-200 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[11px] font-black text-slate-950">
                    1
                  </span>
                  <span>
                    하단(또는 상단) Safari 도구 막대에서{' '}
                    <strong className="inline-flex items-center gap-0.5 text-amber-300">
                      <Share className="h-3.5 w-3.5 inline" /> 공유
                    </strong>{' '}
                    버튼을 누르세요.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[11px] font-black text-slate-950">
                    2
                  </span>
                  <span>
                    메뉴를 내려{' '}
                    <strong className="inline-flex items-center gap-0.5 text-amber-300">
                      <PlusSquare className="h-3.5 w-3.5 inline" /> 홈 화면에 추가
                    </strong>
                    를 선택하세요.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[11px] font-black text-slate-950">
                    3
                  </span>
                  <span>
                    오른쪽 상단 <strong className="text-white">추가</strong>를 누르면 홈 화면에{' '}
                    <strong className="text-amber-300">VAMOS</strong> 앱이 생성됩니다.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer"
              >
                확인
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
