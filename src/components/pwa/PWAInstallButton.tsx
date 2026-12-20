import React, { useState } from 'react';
import {
  Download,
  Share,
  PlusSquare,
  CheckCircle2,
  X,
  MoreVertical,
  ExternalLink,
  Copy,
  Check,
  MonitorDown,
} from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, justInstalled, isInstalling, platform, install } =
    usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const appUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://inside.thevamos.kr';

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setCopiedUrl(false);
    }
  };

  const handleClick = async () => {
    setFeedbackMsg(null);

    // 1. Official Chromium / Android Chrome / PC install prompt
    if (isInstallable) {
      const result = await install();
      if (result === 'accepted') {
        setFeedbackMsg('VAMOS 앱 설치가 완료되었습니다. 홈 화면에서 실행해 주세요.');
      } else if (result === 'dismissed') {
        setFeedbackMsg('앱 설치가 취소되었습니다. 언제든 다시 설치할 수 있습니다.');
      } else if (result === 'unavailable' || result === 'error') {
        setShowGuideModal(true);
      }
      return;
    }

    // 2. iOS / Android fallback / Desktop fallback guide modal
    setShowGuideModal(true);
  };

  // Already running as installed app (show one-time success toast right after install, otherwise hide cleanly)
  if (isInstalled) {
    if (!justInstalled && !feedbackMsg) return null;
    return (
      <div className="mt-2.5 flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-3.5 py-2.5 text-xs font-semibold text-emerald-300">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
        <span>VAMOS 앱 설치가 완료되었습니다. 홈 화면에서 실행해 주세요.</span>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={isInstalling}
        className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-amber-400/50 bg-slate-900/75 px-4 py-2.5 text-xs font-bold text-amber-300 shadow-sm hover:bg-amber-500/15 hover:border-amber-400 active:scale-[0.99] transition-all disabled:opacity-60 cursor-pointer"
      >
        <Download className="h-4 w-4 shrink-0 text-amber-400" />
        <span>{isInstalling ? '설치 창 여는 중...' : 'VAMOS 앱 설치'}</span>
      </button>

      {feedbackMsg && (
        <p className="mt-2 text-center text-[11px] font-medium text-amber-200/90 leading-snug">
          {feedbackMsg}
        </p>
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0F1E36] p-5 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-700/80">
              <div className="flex items-center gap-2.5">
                <img
                  src="/apple-touch-icon.png"
                  alt="VAMOS"
                  className="h-9 w-9 rounded-xl ring-1 ring-amber-400/40"
                />
                <div>
                  <h3 className="text-sm font-bold text-white">VAMOS 앱 설치 안내</h3>
                  <p className="text-[11px] text-slate-400">
                    {platform === 'ios-safari' && 'iPhone / iPad · Safari'}
                    {platform === 'ios-inapp' && 'iPhone / iPad · 인앱 브라우저 감지'}
                    {platform === 'ios-other' && 'iPhone / iPad · Safari 브라우저 필요'}
                    {platform === 'android-chrome' && 'Android · Chrome'}
                    {platform === 'android-inapp' && 'Android · 인앱 브라우저 감지'}
                    {platform === 'android-other' && 'Android · 브라우저 메뉴 설치'}
                    {platform === 'desktop' && 'PC 브라우저 설치 안내'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="닫기"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body by Platform */}
            {platform === 'ios-safari' && (
              <div className="mt-4 space-y-3.5">
                {/* Visual illustration of iOS Safari share button */}
                <div className="rounded-xl border border-slate-700/80 bg-slate-900/80 p-3 flex items-center justify-between">
                  <div className="text-[11px] text-slate-300 leading-snug">
                    <span className="font-bold text-white">Safari 도구 막대</span>의{' '}
                    <span className="text-amber-300 font-bold">공유 아이콘</span>을 찾으세요
                    <span className="block text-[10px] text-slate-400 mt-0.5">
                      iPhone은 하단, iPad는 상단에 위치
                    </span>
                  </div>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/50 bg-amber-500/15 text-amber-300">
                    <Share className="h-5 w-5" />
                  </div>
                </div>

                <ol className="space-y-2.5 text-xs text-slate-200 leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[11px] font-black text-slate-950">
                      1
                    </span>
                    <span>
                      Safari 도구 막대의{' '}
                      <strong className="inline-flex items-center gap-0.5 text-amber-300">
                        <Share className="h-3.5 w-3.5 inline" /> 공유
                      </strong>{' '}
                      버튼을 누릅니다.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[11px] font-black text-slate-950">
                      2
                    </span>
                    <span>
                      아래로 스크롤해{' '}
                      <strong className="inline-flex items-center gap-0.5 text-amber-300">
                        <PlusSquare className="h-3.5 w-3.5 inline" /> 홈 화면에 추가
                      </strong>
                      를 선택합니다.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[11px] font-black text-slate-950">
                      3
                    </span>
                    <span>
                      오른쪽 상단 <strong className="text-white">추가</strong>를 누르면 홈 화면에{' '}
                      <strong className="text-amber-300">VAMOS</strong> 앱 설치가 완료됩니다.
                    </span>
                  </li>
                </ol>
              </div>
            )}

            {(platform === 'ios-inapp' || platform === 'ios-other') && (
              <div className="mt-4 space-y-3 text-xs text-slate-200 leading-relaxed">
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-950/30 p-3 text-amber-200">
                  <ExternalLink className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                  <p>
                    아이폰·아이패드에서는{' '}
                    <strong className="text-white">Safari 브라우저</strong>에서만 홈 화면 앱 추가를
                    지원합니다. 현재 브라우저에서 바로 추가되지 않을 수 있습니다.
                  </p>
                </div>
                <p className="text-slate-300">
                  아래 주소를 복사해 <strong className="text-white">Safari</strong>에서 연 뒤{' '}
                  <strong className="text-amber-300">공유 → 홈 화면에 추가</strong>를 진행해 주세요.
                </p>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800/90 py-2.5 text-xs font-semibold text-white hover:bg-slate-700 cursor-pointer"
                >
                  {copiedUrl ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-300">주소가 복사되었습니다</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-amber-400" />
                      <span>접속 주소 복사하기</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {platform === 'android-inapp' && (
              <div className="mt-4 space-y-3 text-xs text-slate-200 leading-relaxed">
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-950/30 p-3 text-amber-200">
                  <ExternalLink className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                  <p>
                    카카오톡 등 인앱 브라우저에서는 앱 설치 창이 열리지 않습니다. 우측 하단(또는
                    상단) 메뉴에서 <strong className="text-white">다른 브라우저(Chrome)로 열기</strong>
                    를 선택해 주세요.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800/90 py-2.5 text-xs font-semibold text-white hover:bg-slate-700 cursor-pointer"
                >
                  {copiedUrl ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-300">주소가 복사되었습니다</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-amber-400" />
                      <span>Chrome에서 열기 위해 주소 복사</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {(platform === 'android-chrome' || platform === 'android-other') && (
              <ol className="mt-4 space-y-2.5 text-xs text-slate-200 leading-relaxed">
                <li className="text-[11px] text-slate-400 pb-1">
                  브라우저의 자동 설치 창이 아직 준비되지 않았습니다. 아래 메뉴로 바로 설치할 수
                  있습니다.
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[11px] font-black text-slate-950">
                    1
                  </span>
                  <span>
                    브라우저 우측 상단{' '}
                    <strong className="inline-flex items-center gap-0.5 text-amber-300">
                      <MoreVertical className="h-3.5 w-3.5 inline" /> 더보기 메뉴
                    </strong>
                    를 누릅니다.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[11px] font-black text-slate-950">
                    2
                  </span>
                  <span>
                    <strong className="text-amber-300">앱 설치</strong> 또는{' '}
                    <strong className="text-amber-300">홈 화면에 추가</strong>를 선택합니다.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[11px] font-black text-slate-950">
                    3
                  </span>
                  <span>
                    <strong className="text-white">설치</strong>를 누르면 홈 화면에{' '}
                    <strong className="text-amber-300">VAMOS</strong> 앱이 추가됩니다.
                  </span>
                </li>
              </ol>
            )}

            {platform === 'desktop' && (
              <div className="mt-4 space-y-3 text-xs text-slate-200 leading-relaxed">
                <div className="flex items-start gap-2.5 rounded-xl border border-slate-700/80 bg-slate-900/80 p-3">
                  <MonitorDown className="h-5 w-5 shrink-0 text-amber-400 mt-0.5" />
                  <p>
                    PC에서는 <strong className="text-white">Chrome 또는 Edge</strong> 브라우저
                    주소창 오른쪽의 <strong className="text-amber-300">설치 아이콘</strong> 또는
                    우측 상단 메뉴(<MoreVertical className="h-3 w-3 inline" />) →{' '}
                    <strong className="text-amber-300">VAMOS INSIDE 설치</strong>를 선택해 주세요.
                  </p>
                </div>
                <p className="text-[11px] text-slate-400">
                  현재 브라우저가 자동 설치를 지원하지 않는 경우 Chrome·Edge에서 다시 접속해
                  주세요.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="mt-5 w-full rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer"
            >
              확인
            </button>
          </div>
        </div>
      )}
    </>
  );
};
