import { doc, getDoc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type {
  PushCategory,
  PushPreferences,
  PushSubscriptionRecord,
  UserProfile,
} from '../types';

const PUSH_COLLECTION = 'push_subscriptions';

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  contract_celebrations: true,
  notices: true,
  events: true,
  employee_of_the_month: true,
};

export interface PushEnvironmentInfo {
  supported: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  iosInstallRequired: boolean;
  permission: NotificationPermission | 'unsupported';
  platformLabel: string;
}

export function detectPushEnvironment(): PushEnvironmentInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      supported: false,
      isIOS: false,
      isStandalone: false,
      iosInstallRequired: false,
      permission: 'unsupported',
      platformLabel: 'Unknown',
    };
  }

  const ua = navigator.userAgent.toLowerCase();
  const isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /android/.test(ua);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;

  const hasPushApis =
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const iosInstallRequired = isIOS && !isStandalone;
  const permission: NotificationPermission | 'unsupported' =
    'Notification' in window ? Notification.permission : 'unsupported';

  let platformLabel = 'Desktop Web';
  if (isIOS) platformLabel = isStandalone ? 'iOS PWA' : 'iOS Safari';
  else if (isAndroid) platformLabel = isStandalone ? 'Android PWA' : 'Android Web';
  else if (isStandalone) platformLabel = 'Desktop PWA';

  return {
    supported: hasPushApis && !iosInstallRequired,
    isIOS,
    isStandalone,
    iosInstallRequired,
    permission,
    platformLabel,
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

async function hashEndpointToDocId(endpoint: string): Promise<string> {
  if (window.crypto?.subtle) {
    const data = new TextEncoder().encode(endpoint);
    const digest = await window.crypto.subtle.digest('SHA-256', data);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `sub_${hex.slice(0, 36)}`;
  }
  let hash = 0;
  for (let i = 0; i < endpoint.length; i += 1) {
    hash = (hash * 31 + endpoint.charCodeAt(i)) | 0;
  }
  return `sub_${Math.abs(hash)}_${endpoint.length}`;
}

export async function getPushServerStatus(): Promise<{ configured: boolean; reason?: string }> {
  try {
    const res = await fetch('/api/push/status', { cache: 'no-store' });
    if (!res.ok) {
      return { configured: false, reason: '푸시 발송 서버에 연결할 수 없습니다.' };
    }
    return (await res.json()) as { configured: boolean; reason?: string };
  } catch {
    return { configured: false, reason: '푸시 발송 서버에 연결할 수 없습니다.' };
  }
}

async function getReadyServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (!existing) {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  }
  return navigator.serviceWorker.ready;
}

export interface DevicePushState {
  isSubscribed: boolean;
  subscriptionDocId: string | null;
  preferences: PushPreferences;
}

export async function getCurrentDevicePushState(
  profile: UserProfile | null
): Promise<DevicePushState> {
  if (!profile?.uid || !detectPushEnvironment().supported) {
    return {
      isSubscribed: false,
      subscriptionDocId: null,
      preferences: { ...DEFAULT_PUSH_PREFERENCES },
    };
  }

  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) {
      return {
        isSubscribed: false,
        subscriptionDocId: null,
        preferences: { ...DEFAULT_PUSH_PREFERENCES },
      };
    }
    const sub = await reg.pushManager.getSubscription();
    if (!sub) {
      return {
        isSubscribed: false,
        subscriptionDocId: null,
        preferences: { ...DEFAULT_PUSH_PREFERENCES },
      };
    }

    const docId = await hashEndpointToDocId(sub.endpoint);
    const snap = await getDoc(doc(db, PUSH_COLLECTION, docId));
    if (!snap.exists()) {
      return {
        isSubscribed: false,
        subscriptionDocId: docId,
        preferences: { ...DEFAULT_PUSH_PREFERENCES },
      };
    }

    const data = snap.data() as PushSubscriptionRecord;
    const belongsToMe = data.userId === profile.uid && data.enabled !== false;
    return {
      isSubscribed: belongsToMe,
      subscriptionDocId: docId,
      preferences: {
        contract_celebrations: data.preferences?.contract_celebrations !== false,
        notices: data.preferences?.notices !== false,
        events: data.preferences?.events !== false,
        employee_of_the_month: data.preferences?.employee_of_the_month !== false,
      },
    };
  } catch (err) {
    console.warn('getCurrentDevicePushState error:', err);
    return {
      isSubscribed: false,
      subscriptionDocId: null,
      preferences: { ...DEFAULT_PUSH_PREFERENCES },
    };
  }
}

export async function subscribeDeviceToPush(
  profile: UserProfile,
  preferences: PushPreferences = DEFAULT_PUSH_PREFERENCES
): Promise<{ ok: true; subscriptionDocId: string; preferences: PushPreferences } | { ok: false; error: string }> {
  const env = detectPushEnvironment();
  if (env.iosInstallRequired) {
    return {
      ok: false,
      error: 'iPhone/iPad는 Safari 공유 버튼 → "홈 화면에 추가"로 앱을 설치한 뒤 앱에서 알림을 켜 주세요.',
    };
  }
  if (!env.supported) {
    return {
      ok: false,
      error: '현재 브라우저에서는 웹 푸시 알림을 지원하지 않습니다.',
    };
  }

  const keyRes = await fetch('/api/push/public-key', { cache: 'no-store' });
  const keyJson = (await keyRes.json().catch(() => ({}))) as {
    configured?: boolean;
    publicKey?: string;
    error?: string;
  };
  if (!keyRes.ok || !keyJson.configured || !keyJson.publicKey) {
    return {
      ok: false,
      error: keyJson.error || '서버 푸시 발송 키(VAPID)가 아직 설정되지 않았습니다.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission === 'denied') {
    return {
      ok: false,
      error: '알림 권한이 차단되었습니다. 기기 또는 브라우저 설정에서 알림을 허용해 주세요.',
    };
  }
  if (permission !== 'granted') {
    return { ok: false, error: '알림 권한이 허용되지 않았습니다.' };
  }

  const reg = await getReadyServiceWorkerRegistration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyJson.publicKey),
    });
  }

  const p256dh = arrayBufferToBase64(sub.getKey('p256dh'));
  const auth = arrayBufferToBase64(sub.getKey('auth'));
  if (!p256dh || !auth) {
    return { ok: false, error: '푸시 암호화 키를 생성하지 못했습니다.' };
  }

  const docId = await hashEndpointToDocId(sub.endpoint);
  const nowIso = new Date().toISOString();
  const record: PushSubscriptionRecord = {
    id: docId,
    userId: profile.uid,
    userName: profile.name,
    userTeam: profile.team || profile.department || '',
    endpoint: sub.endpoint,
    p256dh,
    auth,
    enabled: true,
    preferences: { ...preferences },
    isStandalone: env.isStandalone,
    platform: env.platformLabel,
    userAgent: navigator.userAgent.slice(0, 240),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await setDoc(doc(db, PUSH_COLLECTION, docId), record);
  window.dispatchEvent(new CustomEvent('vamos_push_state_updated'));
  return { ok: true, subscriptionDocId: docId, preferences: record.preferences };
}

export async function unsubscribeDeviceFromPush(profile: UserProfile | null): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      const docId = await hashEndpointToDocId(sub.endpoint);
      await sub.unsubscribe().catch(() => {});
      if (profile?.uid) {
        await deleteDoc(doc(db, PUSH_COLLECTION, docId)).catch(() => {});
      }
    }
  } finally {
    window.dispatchEvent(new CustomEvent('vamos_push_state_updated'));
  }
}

export async function updateDevicePushPreferences(
  subscriptionDocId: string,
  preferences: PushPreferences
): Promise<void> {
  await updateDoc(doc(db, PUSH_COLLECTION, subscriptionDocId), {
    preferences: { ...preferences },
    updatedAt: new Date().toISOString(),
  });
}

export async function sendTestPushToSelf(
  actorUid: string,
  subscriptionDocId: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actorUid, subscriptionDocId }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error || '테스트 푸시 발송에 실패했습니다.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: '네트워크 오류로 테스트 푸시를 보내지 못했습니다.' };
  }
}

/**
 * Non-blocking push dispatch triggered right after creating a new post in one of the 4 menus.
 * Errors are swallowed gracefully so saving posts never fails.
 */
export function triggerNewPostPushNotification(params: {
  category: PushCategory;
  postId: string;
  actorUid: string;
}): void {
  if (typeof window === 'undefined') return;
  if (!params.postId || !params.actorUid) return;

  fetch('/api/push/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  }).catch((err) => {
    console.warn('Push dispatch skipped:', err);
  });
}
