import fs from 'node:fs';
import path from 'node:path';
import { setVapidDetails, sendNotification } from 'web-push';

export type PushCategory =
  | 'contract_celebrations'
  | 'notices'
  | 'events'
  | 'employee_of_the_month';

const VALID_CATEGORIES = new Set<PushCategory>([
  'contract_celebrations',
  'notices',
  'events',
  'employee_of_the_month',
]);

const EXECUTIVE_POSITIONS = new Set(['대표', '이사', '본부장', '관리자']);
const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{3,160}$/;

const ALLOWED_PUSH_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'web.push.apple.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'wns.windows.com',
]);

const ALLOWED_PUSH_SUFFIXES = [
  '.push.apple.com',
  '.notify.windows.com',
  '.push.services.mozilla.com',
];

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey?: string;
};

const FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

let vapidInitialized = false;
const testRateLimit = new Map<string, number>();

export function getVapidPublicKey(): string | null {
  const pub = process.env.VAPID_PUBLIC_KEY?.trim() || '';
  const priv = process.env.VAPID_PRIVATE_KEY?.trim() || '';
  return pub && priv ? pub : null;
}

export function isPushConfigured(): boolean {
  return getVapidPublicKey() !== null;
}

function ensureVapidReady(): boolean {
  if (vapidInitialized) return true;
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@thevamos.kr';

  if (!publicKey || !privateKey) {
    return false;
  }

  try {
    setVapidDetails(subject, publicKey, privateKey);
    vapidInitialized = true;
    return true;
  } catch (err) {
    console.error('Invalid VAPID configuration:', err instanceof Error ? err.message : err);
    return false;
  }
}

export function isAllowedPushEndpoint(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length < 10 || rawUrl.length > 2048) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;

  const host = parsed.hostname.toLowerCase();
  if (ALLOWED_PUSH_EXACT_HOSTS.has(host)) return true;
  return ALLOWED_PUSH_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

interface FirestoreRestValue {
  stringValue?: string;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  nullValue?: null;
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

interface FirestoreRestDoc {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}

function decodeFirestoreFields(fields?: Record<string, FirestoreRestValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    if ('stringValue' in v) out[k] = v.stringValue;
    else if ('booleanValue' in v) out[k] = v.booleanValue;
    else if ('integerValue' in v) out[k] = Number(v.integerValue);
    else if ('doubleValue' in v) out[k] = v.doubleValue;
    else if ('nullValue' in v) out[k] = null;
    else if (v.mapValue?.fields) out[k] = decodeFirestoreFields(v.mapValue.fields);
  }
  return out;
}

function encodeFirestoreFields(obj: Record<string, string | number | boolean>): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string') fields[k] = { stringValue: v };
    else if (typeof v === 'boolean') fields[k] = { booleanValue: v };
    else if (typeof v === 'number') fields[k] = { integerValue: String(Math.round(v)) };
  }
  return fields;
}

function appendApiKey(url: string): string {
  if (!firebaseConfig.apiKey) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}key=${encodeURIComponent(firebaseConfig.apiKey)}`;
}

async function getFirestoreDoc(
  collectionName: string,
  docId: string
): Promise<Record<string, unknown> | null> {
  if (!SAFE_DOC_ID_RE.test(docId)) return null;
  const url = appendApiKey(
    `${FIRESTORE_BASE_URL}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`
  );
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Firestore read failed (${res.status}) for ${collectionName}/${docId}`);
  }
  const doc = (await res.json()) as FirestoreRestDoc;
  return decodeFirestoreFields(doc.fields);
}

async function deletePushSubscriptionDoc(docId: string): Promise<void> {
  if (!SAFE_DOC_ID_RE.test(docId)) return;
  const url = appendApiKey(
    `${FIRESTORE_BASE_URL}/push_subscriptions/${encodeURIComponent(docId)}`
  );
  await fetch(url, { method: 'DELETE' }).catch(() => {});
}

async function claimDeliveryLog(
  logId: string,
  meta: { category: string; postId: string; actorUid: string; title: string }
): Promise<boolean> {
  const url = appendApiKey(
    `${FIRESTORE_BASE_URL}/push_delivery_logs?documentId=${encodeURIComponent(logId)}`
  );
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: encodeFirestoreFields({
        id: logId,
        category: meta.category,
        postId: meta.postId,
        actorUid: meta.actorUid,
        title: meta.title.slice(0, 120),
        createdAt: new Date().toISOString(),
      }),
    }),
  });

  if (res.status === 409) return false; // Already dispatched
  if (!res.ok) {
    throw new Error(`Delivery log creation failed (${res.status})`);
  }
  return true;
}

async function updateDeliveryLogResult(
  logId: string,
  stats: { targetCount: number; sentCount: number; failedCount: number; expiredCount: number }
): Promise<void> {
  const url = appendApiKey(
    `${FIRESTORE_BASE_URL}/push_delivery_logs/${encodeURIComponent(logId)}?updateMask.fieldPaths=targetCount&updateMask.fieldPaths=sentCount&updateMask.fieldPaths=failedCount&updateMask.fieldPaths=expiredCount&updateMask.fieldPaths=completedAt`
  );
  await fetch(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: encodeFirestoreFields({
        targetCount: stats.targetCount,
        sentCount: stats.sentCount,
        failedCount: stats.failedCount,
        expiredCount: stats.expiredCount,
        completedAt: new Date().toISOString(),
      }),
    }),
  }).catch(() => {});
}

interface StoredPushSub {
  docId: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  enabled: boolean;
  preferences: Record<string, boolean>;
}

async function listActivePushSubscriptions(): Promise<StoredPushSub[]> {
  const items: StoredPushSub[] = [];
  let pageToken = '';

  for (let page = 0; page < 20; page++) {
    const query = pageToken
      ? `?pageSize=200&pageToken=${encodeURIComponent(pageToken)}`
      : '?pageSize=200';
    const res = await fetch(appendApiKey(`${FIRESTORE_BASE_URL}/push_subscriptions${query}`));
    if (res.status === 404) break;
    if (!res.ok) {
      throw new Error(`Firestore list push_subscriptions failed (${res.status})`);
    }
    const json = (await res.json()) as {
      documents?: FirestoreRestDoc[];
      nextPageToken?: string;
    };
    for (const d of json.documents || []) {
      const nameParts = (d.name || '').split('/');
      const docId = nameParts[nameParts.length - 1] || '';
      const data = decodeFirestoreFields(d.fields);
      const endpoint = typeof data.endpoint === 'string' ? data.endpoint : '';
      const p256dh = typeof data.p256dh === 'string' ? data.p256dh : '';
      const auth = typeof data.auth === 'string' ? data.auth : '';
      const userId = typeof data.userId === 'string' ? data.userId : '';
      const enabled = data.enabled !== false;
      const rawPrefs = (data.preferences || {}) as Record<string, unknown>;
      const preferences: Record<string, boolean> = {
        contract_celebrations: rawPrefs.contract_celebrations !== false,
        notices: rawPrefs.notices !== false,
        events: rawPrefs.events !== false,
        employee_of_the_month: rawPrefs.employee_of_the_month !== false,
      };

      if (docId && enabled && p256dh && auth && isAllowedPushEndpoint(endpoint)) {
        items.push({ docId, userId, endpoint, p256dh, auth, enabled, preferences });
      }
    }
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }

  return items;
}

function canActorTriggerCategory(userDoc: Record<string, unknown>, category: PushCategory): boolean {
  if (userDoc.status !== 'active') return false;
  const role = String(userDoc.role || '');
  const position = String(userDoc.position || '');
  const isAdminOrExec = role === 'admin' || EXECUTIVE_POSITIONS.has(position);
  if (isAdminOrExec) return true;
  if (category === 'contract_celebrations') {
    return position.includes('팀장');
  }
  return false;
}

function buildNotificationContent(
  category: PushCategory,
  postId: string,
  postDoc: Record<string, unknown>
): { title: string; body: string; url: string; tag: string } | null {
  const safeUrl = `/?menu=${encodeURIComponent(category)}&postId=${encodeURIComponent(postId)}`;
  const tag = `${category}-${postId}`;

  if (category === 'contract_celebrations') {
    const siteName = String(postDoc.siteName || '').trim();
    const unitNumber = String(postDoc.unitNumber || '').trim();
    const manager = String(postDoc.contractManagerName || postDoc.primaryCounselorName || '').trim();
    const body = manager
      ? `${siteName} · ${unitNumber} (담당: ${manager})`
      : `${siteName} · ${unitNumber}`;
    return {
      title: '🎉 새로운 계약 축하 소식',
      body: body.slice(0, 140),
      url: safeUrl,
      tag,
    };
  }

  if (category === 'notices') {
    const isImportant = postDoc.isImportant === true;
    const titleText = String(postDoc.title || '새 공지사항').trim();
    return {
      title: isImportant ? '📢 [중요] 새 사내 공지사항' : '📢 새 사내 공지사항',
      body: titleText.slice(0, 140),
      url: safeUrl,
      tag,
    };
  }

  if (category === 'events') {
    const titleText = String(postDoc.title || '새 프로모션 & 이벤트').trim();
    return {
      title: '🎁 새 프로모션 & 이벤트',
      body: titleText.slice(0, 140),
      url: safeUrl,
      tag,
    };
  }

  if (category === 'employee_of_the_month') {
    if (postDoc.isPublic === false) return null;
    const yearMonth = String(postDoc.yearMonth || '').trim();
    const empName = String(postDoc.employeeName || '').trim();
    const pos = String(postDoc.position || '').trim();
    const team = String(postDoc.team || postDoc.department || '').trim();
    const summary = `${empName}${pos ? ` ${pos}` : ''}${team ? ` (${team})` : ''}`;
    return {
      title: `🏆 ${yearMonth ? `${yearMonth} ` : ''}이달의 우수직원 선정`,
      body: summary.slice(0, 140),
      url: safeUrl,
      tag,
    };
  }

  return null;
}

export async function dispatchCategoryPush(params: {
  category: unknown;
  postId: unknown;
  actorUid: unknown;
}): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  if (!ensureVapidReady()) {
    return {
      status: 503,
      body: { ok: false, configured: false, error: '서버 VAPID 푸시 키가 아직 설정되지 않았습니다.' },
    };
  }

  const category = typeof params.category === 'string' ? (params.category as PushCategory) : null;
  const postId = typeof params.postId === 'string' ? params.postId.trim() : '';
  const actorUid = typeof params.actorUid === 'string' ? params.actorUid.trim() : '';

  if (!category || !VALID_CATEGORIES.has(category)) {
    return { status: 400, body: { ok: false, error: 'Invalid notification category' } };
  }
  if (!SAFE_DOC_ID_RE.test(postId) || !SAFE_DOC_ID_RE.test(actorUid)) {
    return { status: 400, body: { ok: false, error: 'Invalid postId or actorUid' } };
  }

  // Verify caller role against Firestore users collection
  const actorDoc = await getFirestoreDoc('users', actorUid);
  if (!actorDoc || !canActorTriggerCategory(actorDoc, category)) {
    return { status: 403, body: { ok: false, error: 'Not authorized to send push notifications for this menu' } };
  }

  // Verify the newly created post actually exists and build content from server-read doc
  const postDoc = await getFirestoreDoc(category, postId);
  if (!postDoc) {
    return { status: 404, body: { ok: false, error: 'Referenced post not found' } };
  }

  const content = buildNotificationContent(category, postId, postDoc);
  if (!content) {
    return { status: 200, body: { ok: true, skipped: true, reason: 'Post is not public' } };
  }

  // Prevent duplicate pushes for the same post
  const logId = `${category}__${postId}`;
  const claimed = await claimDeliveryLog(logId, {
    category,
    postId,
    actorUid,
    title: content.title,
  });
  if (!claimed) {
    return { status: 200, body: { ok: true, skipped: true, reason: 'Already sent' } };
  }

  const allSubs = await listActivePushSubscriptions();
  const targetSubs = allSubs.filter((s) => s.preferences[category] !== false);

  const payloadStr = JSON.stringify({
    title: content.title,
    body: content.body,
    category,
    postId,
    url: content.url,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: content.tag,
  });

  let sentCount = 0;
  let failedCount = 0;
  let expiredCount = 0;

  const CONCURRENCY = 20;
  for (let i = 0; i < targetSubs.length; i += CONCURRENCY) {
    const batch = targetSubs.slice(i, i + CONCURRENCY);
    await Promise.allSettled(
      batch.map(async (sub) => {
        try {
          await sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payloadStr,
            { TTL: 86400, urgency: 'normal' }
          );
          sentCount += 1;
        } catch (err) {
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            expiredCount += 1;
            await deletePushSubscriptionDoc(sub.docId);
          } else {
            failedCount += 1;
          }
        }
      })
    );
  }

  await updateDeliveryLogResult(logId, {
    targetCount: targetSubs.length,
    sentCount,
    failedCount,
    expiredCount,
  });

  return {
    status: 200,
    body: { ok: true, targetCount: targetSubs.length, sentCount, failedCount, expiredCount },
  };
}

export async function dispatchSelfTestPush(params: {
  actorUid: unknown;
  subscriptionDocId: unknown;
}): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  if (!ensureVapidReady()) {
    return {
      status: 503,
      body: { ok: false, configured: false, error: '서버 VAPID 푸시 키가 아직 설정되지 않았습니다.' },
    };
  }

  const actorUid = typeof params.actorUid === 'string' ? params.actorUid.trim() : '';
  const subDocId = typeof params.subscriptionDocId === 'string' ? params.subscriptionDocId.trim() : '';

  if (!SAFE_DOC_ID_RE.test(actorUid) || !SAFE_DOC_ID_RE.test(subDocId)) {
    return { status: 400, body: { ok: false, error: 'Invalid parameters' } };
  }

  const lastSent = testRateLimit.get(actorUid) || 0;
  if (Date.now() - lastSent < 15_000) {
    return { status: 429, body: { ok: false, error: '잠시 후 다시 시도해 주세요. (15초 제한)' } };
  }

  const subDoc = await getFirestoreDoc('push_subscriptions', subDocId);
  if (!subDoc || subDoc.userId !== actorUid) {
    return { status: 404, body: { ok: false, error: '등록된 기기 구독 정보를 찾을 수 없습니다.' } };
  }

  const endpoint = typeof subDoc.endpoint === 'string' ? subDoc.endpoint : '';
  const p256dh = typeof subDoc.p256dh === 'string' ? subDoc.p256dh : '';
  const auth = typeof subDoc.auth === 'string' ? subDoc.auth : '';
  if (!p256dh || !auth || !isAllowedPushEndpoint(endpoint)) {
    return { status: 400, body: { ok: false, error: '유효하지 않은 푸시 구독 정보입니다.' } };
  }

  testRateLimit.set(actorUid, Date.now());

  const payloadStr = JSON.stringify({
    title: '🔔 VAMOS 푸시 알림 테스트',
    body: '이 기기에서 계약 축하·공지·이벤트·우수직원 알림을 정상 수신할 수 있습니다.',
    category: 'notices',
    postId: 'test',
    url: '/',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: `vamos-test-${Date.now()}`,
  });

  try {
    await sendNotification(
      { endpoint, keys: { p256dh, auth } },
      payloadStr,
      { TTL: 300, urgency: 'high' }
    );
    return { status: 200, body: { ok: true } };
  } catch (err) {
    const statusCode =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode?: number }).statusCode)
        : 0;
    if (statusCode === 404 || statusCode === 410) {
      await deletePushSubscriptionDoc(subDocId);
      return { status: 410, body: { ok: false, error: '기기 구독이 만료되었습니다. 푸시 알림을 다시 켜 주세요.' } };
    }
    return { status: 502, body: { ok: false, error: '푸시 발송 서버 응답 오류가 발생했습니다.' } };
  }
}
