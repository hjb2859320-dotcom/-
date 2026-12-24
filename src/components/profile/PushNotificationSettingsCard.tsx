import React, { useEffect, useState, useCallback } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  AlertCircle,
  Smartphone,
  Send,
  Share,
  PlusSquare,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  DEFAULT_PUSH_PREFERENCES,
  detectPushEnvironment,
  getCurrentDevicePushState,
  getPushServerStatus,
  sendTestPushToSelf,
  subscribeDeviceToPush,
  unsubscribeDeviceFromPush,
  updateDevicePushPreferences,
  type PushEnvironmentInfo,
} from '../../services/pushNotifications';
import type { PushCategory, PushPreferences } from '../../types';

const CATEGORY_ITEMS: { key: PushCategory; label: string; desc: string }[] = [
  {
    key: 'contract_celebrations',
    label: '계약 축하 피드',
    desc: '새 계약 축하 소식이 등록되면 알림',
  },
  {
    key: 'notices',
    label: '사내 공지사항',
    desc: '새 공지(중요 공지 포함) 등록 시 알림',
  },
  {
    key: 'events',
    label: '프로모션 & 이벤트',
    desc: '신규 프로모션 및 사내 이벤트 등록 시 알림',
  },
  {
    key: 'employee_of_the_month',
    label: '이달의 우수직원',
    desc: '공개된 우수직원 선정 소식 등록 시 알림',
  },
];

export const PushNotificationSettingsCard: React.FC = () => {
  const { profile } = useAuth();
  const [env, setEnv] = useState<PushEnvironmentInfo>(() => detectPushEnvironment());
  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null);
  const [serverReason, setServerReason] = useState<string>('');
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [subscriptionDocId, setSubscriptionDocId] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<PushPreferences>({ ...DEFAULT_PUSH_PREFERENCES });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [noticeMsg, setNoticeMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    const nextEnv = detectPushEnvironment();
    setEnv(nextEnv);
    try {
      const [statusRes, deviceState] = await Promise.all([
        getPushServerStatus(),
        getCurrentDevicePushState(profile),
      ]);
      setServerConfigured(statusRes.configured);
      setServerReason(statusRes.reason || '');
      setIsSubscribed(deviceState.isSubscribed);
      setSubscriptionDocId(deviceState.subscriptionDocId);
      setPreferences(deviceState.preferences);
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    loadState();
    const handleSync = () => {
      loadState();
    };
    window.addEventListener('vamos_push_state_updated', handleSync);
    return () => window.removeEventListener('vamos_push_state_updated', handleSync);
  }, [loadState]);

  const handleEnablePush = async () => {
    if (!profile || busy) return;
    setBusy(true);
    setNoticeMsg(null);
    try {
      const res = await subscribeDeviceToPush(profile, preferences);
      if (res.ok) {
        setIsSubscribed(true);
        setSubscriptionDocId(res.subscriptionDocId);
        setPreferences(res.preferences);
        setEnv(detectPushEnvironment());
        setNoticeMsg({ type: 'ok', text: '이 기기에서 앱 푸시 알림 수신이 활성화되었습니다.' });
      } else {
        setEnv(detectPushEnvironment());
        setNoticeMsg({ type: 'err', text: res.error });
      }
    } catch (err) {
      console.error(err);
      setNoticeMsg({ type: 'err', text: '푸시 알림 설정 중 오류가 발생했습니다.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDisablePush = async () => {
    if (busy) return;
    setBusy(true);
    setNoticeMsg(null);
    try {
      await unsubscribeDeviceFromPush(profile);
      setIsSubscribed(false);
      setSubscriptionDocId(null);
      setNoticeMsg({ type: 'ok', text: '이 기기의 푸시 알림 수신이 해제되었습니다.' });
    } catch (err) {
      console.error(err);
      setNoticeMsg({ type: 'err', text: '알림 해제 중 오류가 발생했습니다.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCategory = async (key: PushCategory) => {
    const next: PushPreferences = {
      ...preferences,
      [key]: !preferences[key],
    };
    setPreferences(next);
    setNoticeMsg(null);

    if (isSubscribed && subscriptionDocId) {
      try {
        await updateDevicePushPreferences(subscriptionDocId, next);
      } catch (err) {
        console.error(err);
        setPreferences(preferences);
        setNoticeMsg({ type: 'err', text: '알림 항목 설정을 저장하지 못했습니다.' });
      }
    }
  };

  const handleSendTest = async () => {
    if (!profile?.uid || !subscriptionDocId || testing) return;
    setTesting(true);
    setNoticeMsg(null);
    try {
      const res = await sendTestPushToSelf(profile.uid, subscriptionDocId);
      if (res.ok) {
        setNoticeMsg({ type: 'ok', text: '테스트 알림을 보냈습니다. 기기 상단 알림을 확인해 주세요.' });
      } else {
        setNoticeMsg({ type: 'err', text: res.error || '테스트 알림 전송에 실패했습니다.' });
      }
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              isSubscribed ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'
            }`}
          >
            {isSubscribed ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-sm">모바일 / 앱 푸시 알림 설정</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              설치한 PWA 앱이 닫혀 있어도 새 소식을 알림으로 받아봅니다.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
            <Smartphone className="h-3 w-3" />
            <span>{env.platformLabel}</span>
          </span>
          {!loading && isSubscribed && (
            <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-700">
              수신 중
            </span>
          )}
        </div>
      </div>

      {noticeMsg && (
        <div
          className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${
            noticeMsg.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          {noticeMsg.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          )}
          <span>{noticeMsg.text}</span>
        </div>
      )}

      {env.iosInstallRequired && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-2">
          <p className="font-bold">iPhone / iPad에서는 홈 화면에 앱 설치 후 푸시 알림이 동작합니다.</p>
          <p className="leading-relaxed text-amber-800 flex flex-wrap items-center gap-1">
            <span>1. Safari 하단</span>
            <Share className="h-3.5 w-3.5 inline" />
            <span>공유 버튼 선택 → 2.</span>
            <PlusSquare className="h-3.5 w-3.5 inline" />
            <span><strong>홈 화면에 추가</strong> → 3. 설치된 VAMOS 앱에서 알림 켜기</span>
          </p>
        </div>
      )}

      {serverConfigured === false && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 leading-relaxed">
          <p className="font-bold text-slate-800">푸시 발송 서버 키(VAPID) 설정이 필요합니다.</p>
          <p className="mt-1">
            관리자가 환경변수(<code className="rounded bg-slate-200 px-1">VAPID_PUBLIC_KEY</code>,{' '}
            <code className="rounded bg-slate-200 px-1">VAPID_PRIVATE_KEY</code>,{' '}
            <code className="rounded bg-slate-200 px-1">VAPID_SUBJECT</code>)를 설정하면 즉시 알림 구독과 발송이 활성화됩니다.
            {serverReason ? ` (${serverReason})` : ''}
          </p>
        </div>
      )}

      {env.permission === 'denied' && env.supported && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700 leading-relaxed">
          이 기기/브라우저에서 알림 권한이 차단되어 있습니다. 브라우저 또는 기기 설정에서 VAMOS 알림을 <strong>허용</strong>으로 변경한 뒤 다시 시도해 주세요.
        </div>
      )}

      {/* 4 Category Toggles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {CATEGORY_ITEMS.map((item) => {
          const checked = preferences[item.key];
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleToggleCategory(item.key)}
              className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                checked
                  ? 'border-blue-200 bg-blue-50/50'
                  : 'border-slate-200 bg-slate-50/60 opacity-75'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900">{item.label}</div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">{item.desc}</div>
              </div>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                  checked ? 'bg-blue-600' : 'bg-slate-300'
                }`}
                aria-hidden="true"
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform mt-0.5 ${
                    checked ? 'translate-x-4.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          );
        })}
      </div>

      {/* Primary Action Buttons */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>알림 상태 확인 중...</span>
          </div>
        ) : !isSubscribed ? (
          <button
            type="button"
            disabled={busy || !env.supported || serverConfigured === false}
            onClick={handleEnablePush}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-blue-500 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}
            <span>{busy ? '설정 중...' : '이 기기 푸시 알림 켜기'}</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={testing || serverConfigured === false}
              onClick={handleSendTest}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              <span>{testing ? '전송 중...' : '테스트 알림 보내기'}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleDisablePush}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              <BellOff className="h-3.5 w-3.5" />
              <span>이 기기 알림 끄기</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};
