import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  runTransaction,
  writeBatch,
  serverTimestamp,
  increment,
  type Timestamp,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { triggerNewPostPushNotification } from './pushNotifications';
import type {
  CelebrationEmployeeOption,
  ContractCelebration,
  ContractCelebrationComment,
  ContractCelebrationReaction,
  UserNotificationDoc,
  UserProfile,
} from '../types';

const COLLECTIONS = Object.freeze({
  posts: 'contract_celebrations',
  comments: 'contract_celebration_comments',
  reactions: 'contract_celebration_reactions',
  notifications: 'notifications',
  users: 'users',
});

const EXECUTIVE_POSITIONS = ['대표', '이사', '본부장', '관리자'];
const MAX_IMAGE_DATA_URL_LENGTH = 450_000; // safe under Firestore 1MB doc limit
const MAX_BATCH_OPS = 400; // Firestore batch cap is 500

/* -------------------------------------------------------------
 * ROLE & PERMISSION GUARDS (Matches AuthContext.tsx)
 * ------------------------------------------------------------- */
export function isActiveEmployee(profile: UserProfile | null | undefined): profile is UserProfile {
  return !!profile && profile.status === 'active';
}

export function isExecutiveOrAdmin(profile: UserProfile | null | undefined): boolean {
  if (!isActiveEmployee(profile)) return false;
  return (
    profile.role === 'admin' ||
    EXECUTIVE_POSITIONS.includes(String(profile.position || ''))
  );
}

export function isTeamLeaderRole(profile: UserProfile | null | undefined): boolean {
  if (!isActiveEmployee(profile)) return false;
  const pos = String(profile.position || '');
  return pos === '팀장' || pos.includes('팀장');
}

export function canCreateCelebrationPost(profile: UserProfile | null | undefined): boolean {
  return isExecutiveOrAdmin(profile) || isTeamLeaderRole(profile);
}

export function canModifyCelebrationPost(
  profile: UserProfile | null | undefined,
  post: Pick<ContractCelebration, 'authorId'>
): boolean {
  if (!isActiveEmployee(profile)) return false;
  if (isExecutiveOrAdmin(profile)) return true;
  return isTeamLeaderRole(profile) && post.authorId === profile.uid;
}

export function canModifyCelebrationComment(
  profile: UserProfile | null | undefined,
  comment: Pick<ContractCelebrationComment, 'authorId'>
): boolean {
  if (!isActiveEmployee(profile)) return false;
  if (isExecutiveOrAdmin(profile)) return true;
  return comment.authorId === profile.uid;
}

function ensureOnline(): void {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('인터넷 연결이 끊겨 처리할 수 없습니다. 연결 상태를 확인한 후 다시 시도해 주세요.');
  }
}

function emitCelebrationsUpdated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('vamos_celebrations_updated'));
}

function emitPersonalNotificationsUpdated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('vamos_personal_notifications_updated'));
}

function resolveTimestampIso(serverVal: unknown, fallbackIso?: string): string {
  if (serverVal && typeof (serverVal as Timestamp).toDate === 'function') {
    try {
      return (serverVal as Timestamp).toDate().toISOString();
    } catch {
      // fall through
    }
  }
  return fallbackIso || new Date().toISOString();
}

function sanitizeDocId(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

/* -------------------------------------------------------------
 * IMAGE COMPRESSION (Client-side JPEG compression, <= 450KB)
 * ------------------------------------------------------------- */
export async function compressCelebrationImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('이미지 파일(JPG, PNG, WEBP 등)만 업로드할 수 있습니다.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('원본 이미지 용량은 15MB 이하만 선택할 수 있습니다.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('이미지 파일을 읽는 중 오류가 발생했습니다.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('이미지 형식을 해석할 수 없습니다.'));
    image.src = rawDataUrl;
  });

  const attempts = [
    { maxWidth: 1080, quality: 0.76 },
    { maxWidth: 920, quality: 0.68 },
    { maxWidth: 760, quality: 0.58 },
    { maxWidth: 640, quality: 0.48 },
  ];

  for (const attempt of attempts) {
    const scale = img.width > attempt.maxWidth ? attempt.maxWidth / img.width : 1;
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('이미지 처리 컨텍스트를 생성하지 못했습니다.');
    ctx.drawImage(img, 0, 0, width, height);
    const compressed = canvas.toDataURL('image/jpeg', attempt.quality);
    if (compressed.length <= MAX_IMAGE_DATA_URL_LENGTH) {
      return compressed;
    }
  }

  throw new Error('이미지 용량이 커서 압축 후에도 업로드 제한을 초과했습니다. 다른 이미지를 선택해 주세요.');
}

/* -------------------------------------------------------------
 * EMPLOYEE LOOKUP (Read-only projection, excludes loginPassword)
 * ------------------------------------------------------------- */
export async function getCelebrationEmployeeOptions(): Promise<CelebrationEmployeeOption[]> {
  const snap = await getDocs(
    query(collection(db, COLLECTIONS.users), where('status', '==', 'active'))
  );

  return snap.docs
    .map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        uid: String(raw.uid || d.id),
        name: String(raw.name || ''),
        team: String(raw.team || raw.department || ''),
        department: raw.department ? String(raw.department) : undefined,
        position: String(raw.position || ''),
        status: String(raw.status || 'active') as UserProfile['status'],
        role: raw.role === 'admin' ? 'admin' : 'employee',
      } satisfies CelebrationEmployeeOption;
    })
    .filter((u) => !!u.name && u.status === 'active')
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

/* -------------------------------------------------------------
 * POSTS CRUD (`contract_celebrations`)
 * ------------------------------------------------------------- */
function normalizePostDoc(id: string, data: Record<string, unknown>): ContractCelebration {
  const createdAt = resolveTimestampIso(data.createdAtServer, String(data.createdAt || ''));
  const updatedAt = data.updatedAtServer
    ? resolveTimestampIso(data.updatedAtServer, String(data.updatedAt || createdAt))
    : data.updatedAt
    ? String(data.updatedAt)
    : undefined;

  return {
    id,
    siteId: String(data.siteId || ''),
    siteName: String(data.siteName || ''),
    unitNumber: String(data.unitNumber || ''),
    primaryCounselorId: String(data.primaryCounselorId || ''),
    primaryCounselorName: String(data.primaryCounselorName || ''),
    primaryCounselorTeam: String(data.primaryCounselorTeam || ''),
    primaryCounselorPosition: String(data.primaryCounselorPosition || ''),
    contractManagerId: data.contractManagerId ? String(data.contractManagerId) : null,
    contractManagerName: data.contractManagerName ? String(data.contractManagerName) : null,
    contractManagerTeam: data.contractManagerTeam ? String(data.contractManagerTeam) : null,
    contractManagerPosition: data.contractManagerPosition
      ? String(data.contractManagerPosition)
      : null,
    secondaryCounselorId: data.secondaryCounselorId ? String(data.secondaryCounselorId) : null,
    secondaryCounselorName: data.secondaryCounselorName ? String(data.secondaryCounselorName) : null,
    secondaryCounselorTeam: data.secondaryCounselorTeam ? String(data.secondaryCounselorTeam) : null,
    secondaryCounselorPosition: data.secondaryCounselorPosition
      ? String(data.secondaryCounselorPosition)
      : null,
    contractDate: String(data.contractDate || ''),
    yearMonth: String(data.yearMonth || String(data.contractDate || '').slice(0, 7)),
    message: data.message ? String(data.message) : '',
    imageUrl: data.imageUrl ? String(data.imageUrl) : null,
    reactionCount: Number(data.reactionCount || 0),
    commentCount: Number(data.commentCount || 0),
    status: 'published',
    authorId: String(data.authorId || ''),
    authorName: String(data.authorName || ''),
    authorPosition: String(data.authorPosition || ''),
    authorTeam: String(data.authorTeam || ''),
    createdAt,
    updatedAt,
  };
}

export async function getContractCelebrations(maxItems = 100): Promise<ContractCelebration[]> {
  const q = query(
    collection(db, COLLECTIONS.posts),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => normalizePostDoc(d.id, d.data() as Record<string, unknown>));
}

export async function getContractCelebrationById(postId: string): Promise<ContractCelebration | null> {
  const snap = await getDoc(doc(db, COLLECTIONS.posts, postId));
  if (!snap.exists()) return null;
  return normalizePostDoc(snap.id, snap.data() as Record<string, unknown>);
}

export interface SaveCelebrationPostInput {
  siteId: string;
  siteName: string;
  unitNumber: string;
  primaryCounselorId: string;
  contractManagerId: string;
  secondaryCounselorId?: string | null;
  contractDate: string; // YYYY-MM-DD
  message?: string;
  imageUrl?: string | null;
}

async function fanOutNewPostNotifications(
  post: ContractCelebration,
  recipients: CelebrationEmployeeOption[]
): Promise<void> {
  const uniqueRecipientIds = Array.from(new Set(recipients.map((u) => u.uid).filter(Boolean)));
  if (uniqueRecipientIds.length === 0) return;

  const nowIso = new Date().toISOString();
  const title = '새로운 계약 소식이 등록되었습니다.';
  const message = `${post.siteName} · ${post.unitNumber}`;

  for (let i = 0; i < uniqueRecipientIds.length; i += MAX_BATCH_OPS) {
    const slice = uniqueRecipientIds.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    slice.forEach((userId) => {
      const notifId = `notif_celeb_${sanitizeDocId(post.id)}_${sanitizeDocId(userId)}`;
      const payload: UserNotificationDoc = {
        id: notifId,
        userId,
        type: 'contract_celebration',
        title,
        message,
        postId: post.id,
        siteName: post.siteName,
        unitNumber: post.unitNumber,
        authorName: post.authorName,
        isRead: false,
        createdAt: nowIso,
        createdAtServer: serverTimestamp(),
      };
      batch.set(doc(db, COLLECTIONS.notifications, notifId), payload);
    });
    await batch.commit();
  }

  emitPersonalNotificationsUpdated();
}

export async function createContractCelebration(
  input: SaveCelebrationPostInput,
  actor: UserProfile
): Promise<ContractCelebration> {
  ensureOnline();
  if (!canCreateCelebrationPost(actor)) {
    throw new Error('계약 축하 게시물은 담당 팀장 및 임원진만 등록할 수 있습니다.');
  }

  const siteId = input.siteId.trim();
  const siteName = input.siteName.trim();
  const unitNumber = input.unitNumber.trim();
  const contractDate = input.contractDate.trim();
  const message = (input.message || '').trim();
  const imageUrl = input.imageUrl || null;

  if (!siteId || !siteName) throw new Error('현장명을 선택해 주세요.');
  if (!unitNumber) throw new Error('계약 호수를 입력해 주세요.');
  if (!contractDate) throw new Error('계약일을 선택해 주세요.');
  if (!input.primaryCounselorId) throw new Error('1차 상담사를 선택해 주세요.');
  if (!input.contractManagerId) throw new Error('계약 담당자를 선택해 주세요.');
  if (imageUrl && imageUrl.length > MAX_IMAGE_DATA_URL_LENGTH) {
    throw new Error('이미지 크기가 허용 한도를 초과했습니다.');
  }
  if (input.secondaryCounselorId && input.secondaryCounselorId === input.primaryCounselorId) {
    throw new Error('2차 상담사는 1차 상담사와 다른 직원을 선택해 주세요.');
  }

  const activeEmployees = await getCelebrationEmployeeOptions();
  const primary = activeEmployees.find((e) => e.uid === input.primaryCounselorId);
  if (!primary) {
    throw new Error('1차 상담사는 등록된 재직 직원 중에서만 선택할 수 있습니다.');
  }

  const contractManager = activeEmployees.find((e) => e.uid === input.contractManagerId);
  if (!contractManager) {
    throw new Error('계약 담당자는 등록된 재직 직원 중에서만 선택할 수 있습니다.');
  }

  let secondary: CelebrationEmployeeOption | undefined;
  if (input.secondaryCounselorId) {
    secondary = activeEmployees.find((e) => e.uid === input.secondaryCounselorId);
    if (!secondary) {
      throw new Error('2차 상담사는 등록된 재직 직원 중에서만 선택할 수 있습니다.');
    }
  }

  const nowIso = new Date().toISOString();
  const postId = `celeb_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const payload = {
    id: postId,
    siteId,
    siteName,
    unitNumber,
    primaryCounselorId: primary.uid,
    primaryCounselorName: primary.name,
    primaryCounselorTeam: primary.team || '',
    primaryCounselorPosition: primary.position || '',
    contractManagerId: contractManager.uid,
    contractManagerName: contractManager.name,
    contractManagerTeam: contractManager.team || '',
    contractManagerPosition: contractManager.position || '',
    secondaryCounselorId: secondary ? secondary.uid : null,
    secondaryCounselorName: secondary ? secondary.name : null,
    secondaryCounselorTeam: secondary ? secondary.team || '' : null,
    secondaryCounselorPosition: secondary ? secondary.position || '' : null,
    contractDate,
    yearMonth: contractDate.slice(0, 7),
    message,
    imageUrl,
    reactionCount: 0,
    commentCount: 0,
    status: 'published' as const,
    authorId: actor.uid,
    authorName: actor.name,
    authorPosition: String(actor.position || ''),
    authorTeam: actor.team || actor.department || '',
    createdAt: nowIso,
    createdAtServer: serverTimestamp(),
    updatedAt: nowIso,
    updatedAtServer: serverTimestamp(),
  };

  await setDoc(doc(db, COLLECTIONS.posts, postId), payload);
  const createdPost = normalizePostDoc(postId, payload);

  // Fan out individual notifications to every active employee (isolated from existing performance collections)
  try {
    await fanOutNewPostNotifications(createdPost, activeEmployees);
  } catch (err) {
    console.warn('Notification fan-out failed after celebration post creation:', err);
  }

  // Trigger non-blocking Web Push for installed PWA subscribers
  triggerNewPostPushNotification({
    category: 'contract_celebrations',
    postId: createdPost.id,
    actorUid: actor.uid,
  });

  emitCelebrationsUpdated();
  return createdPost;
}

export async function updateContractCelebration(
  postId: string,
  input: SaveCelebrationPostInput,
  actor: UserProfile
): Promise<ContractCelebration> {
  ensureOnline();
  const existing = await getContractCelebrationById(postId);
  if (!existing) throw new Error('수정할 게시물을 찾을 수 없습니다.');
  if (!canModifyCelebrationPost(actor, existing)) {
    throw new Error('이 게시물을 수정할 권한이 없습니다.');
  }

  const siteId = input.siteId.trim();
  const siteName = input.siteName.trim();
  const unitNumber = input.unitNumber.trim();
  const contractDate = input.contractDate.trim();
  const message = (input.message || '').trim();
  const imageUrl = input.imageUrl === undefined ? existing.imageUrl || null : input.imageUrl;

  if (!siteId || !siteName) throw new Error('현장명을 선택해 주세요.');
  if (!unitNumber) throw new Error('계약 호수를 입력해 주세요.');
  if (!contractDate) throw new Error('계약일을 선택해 주세요.');
  if (!input.primaryCounselorId) throw new Error('1차 상담사를 선택해 주세요.');
  if (!input.contractManagerId) throw new Error('계약 담당자를 선택해 주세요.');
  if (imageUrl && imageUrl.length > MAX_IMAGE_DATA_URL_LENGTH) {
    throw new Error('이미지 크기가 허용 한도를 초과했습니다.');
  }
  if (input.secondaryCounselorId && input.secondaryCounselorId === input.primaryCounselorId) {
    throw new Error('2차 상담사는 1차 상담사와 다른 직원을 선택해 주세요.');
  }

  const activeEmployees = await getCelebrationEmployeeOptions();
  const primary = activeEmployees.find((e) => e.uid === input.primaryCounselorId);
  if (!primary) {
    throw new Error('1차 상담사는 등록된 재직 직원 중에서만 선택할 수 있습니다.');
  }

  const contractManager = activeEmployees.find((e) => e.uid === input.contractManagerId);
  if (!contractManager) {
    throw new Error('계약 담당자는 등록된 재직 직원 중에서만 선택할 수 있습니다.');
  }

  let secondary: CelebrationEmployeeOption | undefined;
  if (input.secondaryCounselorId) {
    secondary = activeEmployees.find((e) => e.uid === input.secondaryCounselorId);
    if (!secondary) {
      throw new Error('2차 상담사는 등록된 재직 직원 중에서만 선택할 수 있습니다.');
    }
  }

  const nowIso = new Date().toISOString();
  const patch = {
    siteId,
    siteName,
    unitNumber,
    primaryCounselorId: primary.uid,
    primaryCounselorName: primary.name,
    primaryCounselorTeam: primary.team || '',
    primaryCounselorPosition: primary.position || '',
    contractManagerId: contractManager.uid,
    contractManagerName: contractManager.name,
    contractManagerTeam: contractManager.team || '',
    contractManagerPosition: contractManager.position || '',
    secondaryCounselorId: secondary ? secondary.uid : null,
    secondaryCounselorName: secondary ? secondary.name : null,
    secondaryCounselorTeam: secondary ? secondary.team || '' : null,
    secondaryCounselorPosition: secondary ? secondary.position || '' : null,
    contractDate,
    yearMonth: contractDate.slice(0, 7),
    message,
    imageUrl,
    updatedAt: nowIso,
    updatedAtServer: serverTimestamp(),
  };

  await updateDoc(doc(db, COLLECTIONS.posts, postId), patch);
  emitCelebrationsUpdated();
  return normalizePostDoc(postId, { ...existing, ...patch });
}

export async function deleteContractCelebration(postId: string, actor: UserProfile): Promise<void> {
  ensureOnline();
  const existing = await getContractCelebrationById(postId);
  if (!existing) throw new Error('삭제할 게시물을 찾을 수 없습니다.');
  if (!canModifyCelebrationPost(actor, existing)) {
    throw new Error('이 게시물을 삭제할 권한이 없습니다.');
  }

  const [commentSnap, reactionSnap, notifSnap] = await Promise.all([
    getDocs(query(collection(db, COLLECTIONS.comments), where('postId', '==', postId))),
    getDocs(query(collection(db, COLLECTIONS.reactions), where('postId', '==', postId))),
    getDocs(query(collection(db, COLLECTIONS.notifications), where('postId', '==', postId))),
  ]);

  const refs = [
    ...commentSnap.docs.map((d) => d.ref),
    ...reactionSnap.docs.map((d) => d.ref),
    ...notifSnap.docs.map((d) => d.ref),
    doc(db, COLLECTIONS.posts, postId),
  ];

  for (let i = 0; i < refs.length; i += MAX_BATCH_OPS) {
    const slice = refs.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    slice.forEach((ref) => batch.delete(ref));
    await batch.commit();
  }

  emitCelebrationsUpdated();
  emitPersonalNotificationsUpdated();
}

/* -------------------------------------------------------------
 * REACTIONS (`contract_celebration_reactions` - 1 per user/post)
 * ------------------------------------------------------------- */
export async function getMyReactionPostIds(userId: string): Promise<Set<string>> {
  if (!userId) return new Set();
  const snap = await getDocs(
    query(collection(db, COLLECTIONS.reactions), where('userId', '==', userId))
  );
  return new Set(snap.docs.map((d) => String(d.data().postId || '')));
}

export async function getPostReactions(postId: string): Promise<ContractCelebrationReaction[]> {
  const snap = await getDocs(
    query(collection(db, COLLECTIONS.reactions), where('postId', '==', postId))
  );
  return snap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        postId: String(data.postId || postId),
        userId: String(data.userId || ''),
        userName: String(data.userName || ''),
        userPosition: String(data.userPosition || ''),
        userTeam: String(data.userTeam || ''),
        createdAt: resolveTimestampIso(data.createdAtServer, String(data.createdAt || '')),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function toggleCelebrationReaction(
  postId: string,
  actor: UserProfile
): Promise<{ reacted: boolean; reactionCount: number }> {
  ensureOnline();
  if (!isActiveEmployee(actor)) {
    throw new Error('승인된 재직 직원만 축하할 수 있습니다.');
  }

  const reactionId = `${sanitizeDocId(postId)}__${sanitizeDocId(actor.uid)}`;
  const postRef = doc(db, COLLECTIONS.posts, postId);
  const reactionRef = doc(db, COLLECTIONS.reactions, reactionId);

  const result = await runTransaction(db, async (tx) => {
    const [postSnap, reactionSnap] = await Promise.all([tx.get(postRef), tx.get(reactionRef)]);
    if (!postSnap.exists()) {
      throw new Error('게시물을 찾을 수 없습니다.');
    }
    const currentCount = Number(postSnap.data().reactionCount || 0);

    if (reactionSnap.exists()) {
      tx.delete(reactionRef);
      const nextCount = Math.max(0, currentCount - 1);
      tx.update(postRef, { reactionCount: nextCount });
      return { reacted: false, reactionCount: nextCount };
    }

    const nowIso = new Date().toISOString();
    tx.set(reactionRef, {
      id: reactionId,
      postId,
      userId: actor.uid,
      userName: actor.name,
      userPosition: String(actor.position || ''),
      userTeam: actor.team || actor.department || '',
      createdAt: nowIso,
      createdAtServer: serverTimestamp(),
    });
    const nextCount = currentCount + 1;
    tx.update(postRef, { reactionCount: nextCount });
    return { reacted: true, reactionCount: nextCount };
  });

  emitCelebrationsUpdated();
  return result;
}

/* -------------------------------------------------------------
 * COMMENTS (`contract_celebration_comments`)
 * ------------------------------------------------------------- */
function normalizeCommentDoc(id: string, data: Record<string, unknown>): ContractCelebrationComment {
  const createdAt = resolveTimestampIso(data.createdAtServer, String(data.createdAt || ''));
  return {
    id,
    postId: String(data.postId || ''),
    content: String(data.content || ''),
    authorId: String(data.authorId || ''),
    authorName: String(data.authorName || ''),
    authorPosition: String(data.authorPosition || ''),
    authorTeam: String(data.authorTeam || ''),
    isEdited: Boolean(data.isEdited),
    createdAt,
    updatedAt: data.updatedAtServer
      ? resolveTimestampIso(data.updatedAtServer, String(data.updatedAt || createdAt))
      : data.updatedAt
      ? String(data.updatedAt)
      : undefined,
  };
}

export async function getPostComments(postId: string): Promise<ContractCelebrationComment[]> {
  const snap = await getDocs(
    query(collection(db, COLLECTIONS.comments), where('postId', '==', postId))
  );
  return snap.docs
    .map((d) => normalizeCommentDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function addCelebrationComment(
  postId: string,
  content: string,
  actor: UserProfile
): Promise<ContractCelebrationComment> {
  ensureOnline();
  if (!isActiveEmployee(actor)) {
    throw new Error('승인된 재직 직원만 댓글을 작성할 수 있습니다.');
  }

  const trimmed = content.trim();
  if (!trimmed) throw new Error('댓글 내용을 입력해 주세요.');
  if (trimmed.length > 1000) throw new Error('댓글은 1,000자 이하로 입력해 주세요.');

  const commentId = `ccom_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const nowIso = new Date().toISOString();
  const postRef = doc(db, COLLECTIONS.posts, postId);
  const commentRef = doc(db, COLLECTIONS.comments, commentId);

  await runTransaction(db, async (tx) => {
    const postSnap = await tx.get(postRef);
    if (!postSnap.exists()) {
      throw new Error('게시물을 찾을 수 없습니다.');
    }
    tx.set(commentRef, {
      id: commentId,
      postId,
      content: trimmed,
      authorId: actor.uid,
      authorName: actor.name,
      authorPosition: String(actor.position || ''),
      authorTeam: actor.team || actor.department || '',
      isEdited: false,
      createdAt: nowIso,
      createdAtServer: serverTimestamp(),
      updatedAt: nowIso,
      updatedAtServer: serverTimestamp(),
    });
    tx.update(postRef, { commentCount: increment(1) });
  });

  emitCelebrationsUpdated();
  return {
    id: commentId,
    postId,
    content: trimmed,
    authorId: actor.uid,
    authorName: actor.name,
    authorPosition: String(actor.position || ''),
    authorTeam: actor.team || actor.department || '',
    isEdited: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function updateCelebrationComment(
  commentId: string,
  content: string,
  actor: UserProfile
): Promise<ContractCelebrationComment> {
  ensureOnline();
  const trimmed = content.trim();
  if (!trimmed) throw new Error('댓글 내용을 입력해 주세요.');
  if (trimmed.length > 1000) throw new Error('댓글은 1,000자 이하로 입력해 주세요.');

  const ref = doc(db, COLLECTIONS.comments, commentId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('수정할 댓글을 찾을 수 없습니다.');

  const existing = normalizeCommentDoc(snap.id, snap.data() as Record<string, unknown>);
  if (!canModifyCelebrationComment(actor, existing)) {
    throw new Error('본인이 작성한 댓글만 수정할 수 있습니다.');
  }

  const nowIso = new Date().toISOString();
  await updateDoc(ref, {
    content: trimmed,
    isEdited: true,
    updatedAt: nowIso,
    updatedAtServer: serverTimestamp(),
  });

  emitCelebrationsUpdated();
  return { ...existing, content: trimmed, isEdited: true, updatedAt: nowIso };
}

export async function deleteCelebrationComment(
  commentId: string,
  postId: string,
  actor: UserProfile
): Promise<void> {
  ensureOnline();
  const commentRef = doc(db, COLLECTIONS.comments, commentId);
  const postRef = doc(db, COLLECTIONS.posts, postId);

  await runTransaction(db, async (tx) => {
    const [commentSnap, postSnap] = await Promise.all([tx.get(commentRef), tx.get(postRef)]);
    if (!commentSnap.exists()) return;
    const existing = normalizeCommentDoc(commentSnap.id, commentSnap.data() as Record<string, unknown>);
    if (!canModifyCelebrationComment(actor, existing)) {
      throw new Error('이 댓글을 삭제할 권한이 없습니다.');
    }
    tx.delete(commentRef);
    if (postSnap.exists()) {
      const currentCount = Number(postSnap.data().commentCount || 0);
      tx.update(postRef, { commentCount: Math.max(0, currentCount - 1) });
    }
  });

  emitCelebrationsUpdated();
}

/* -------------------------------------------------------------
 * PERSONAL NOTIFICATIONS (`notifications` collection)
 * ------------------------------------------------------------- */
export async function getUserNotifications(userId: string): Promise<UserNotificationDoc[]> {
  if (!userId) return [];
  const snap = await getDocs(
    query(collection(db, COLLECTIONS.notifications), where('userId', '==', userId))
  );
  return snap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        userId: String(data.userId || userId),
        type: 'contract_celebration' as const,
        title: String(data.title || '새로운 계약 소식이 등록되었습니다.'),
        message: String(data.message || ''),
        postId: String(data.postId || ''),
        siteName: String(data.siteName || ''),
        unitNumber: String(data.unitNumber || ''),
        authorName: String(data.authorName || 'VAMOS'),
        isRead: Boolean(data.isRead),
        createdAt: resolveTimestampIso(data.createdAtServer, String(data.createdAt || '')),
        readAt: data.readAt ? String(data.readAt) : undefined,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 50);
}

export async function markUserNotificationRead(
  notificationId: string,
  userId: string
): Promise<void> {
  if (!notificationId || !userId) return;
  try {
    const ref = doc(db, COLLECTIONS.notifications, notificationId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    if (snap.data().userId !== userId || snap.data().isRead === true) return;
    await updateDoc(ref, {
      isRead: true,
      readAt: new Date().toISOString(),
      readAtServer: serverTimestamp(),
    });
    emitPersonalNotificationsUpdated();
  } catch (err) {
    console.warn('markUserNotificationRead failed:', err);
  }
}

export async function markAllUserNotificationsRead(userId: string): Promise<void> {
  if (!userId) return;
  try {
    const snap = await getDocs(
      query(
        collection(db, COLLECTIONS.notifications),
        where('userId', '==', userId),
        where('isRead', '==', false)
      )
    );
    if (snap.empty) return;
    const nowIso = new Date().toISOString();
    for (let i = 0; i < snap.docs.length; i += MAX_BATCH_OPS) {
      const slice = snap.docs.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      slice.forEach((d) =>
        batch.update(d.ref, {
          isRead: true,
          readAt: nowIso,
          readAtServer: serverTimestamp(),
        })
      );
      await batch.commit();
    }
    emitPersonalNotificationsUpdated();
  } catch (err) {
    console.warn('markAllUserNotificationsRead failed:', err);
  }
}
