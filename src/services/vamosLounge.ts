import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  runTransaction,
  writeBatch,
  serverTimestamp,
  increment,
  type DocumentReference,
  type Timestamp,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import type {
  LoungeCategory,
  LoungeComment,
  LoungeMediaMeta,
  LoungePost,
  LoungePostStatus,
  UserProfile,
} from '../types';

/* -------------------------------------------------------------
 * ISOLATED COLLECTIONS (Strictly separated from existing portal)
 * ------------------------------------------------------------- */
const COLLECTIONS = Object.freeze({
  posts: 'lounge_posts',
  comments: 'lounge_comments',
  reactions: 'lounge_reactions',
  categories: 'lounge_categories',
  media: 'lounge_media',
  users: 'users', // Read-only author/admin verification
});

const EXECUTIVE_POSITIONS = ['대표', '이사', '본부장', '관리자'];

export const LOUNGE_MAX_IMAGES = 5;
export const LOUNGE_MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB original file cap
export const LOUNGE_ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const LOUNGE_MEDIA_REF_PREFIX = 'lounge_media://';

// Firestore doc size limit is 1MB; keep chunks safely under 450KB chars
const MEDIA_CHUNK_SIZE_CHARS = 450_000;
const MAX_COMPRESSED_DATA_URL_LENGTH = 1_350_000; // <= 3 safe chunks per photo (~1MB binary)
const MAX_BATCH_OPS = 400;

/* -------------------------------------------------------------
 * INITIAL CATEGORIES (Fixed IDs prevent duplicate seeding)
 * ------------------------------------------------------------- */
export const INITIAL_LOUNGE_CATEGORIES: ReadonlyArray<{
  id: string;
  name: string;
  description: string;
  order: number;
}> = [
  { id: 'free', name: '자유게시판', description: '편하게 이야기를 나누는 자유 소통 공간', order: 1 },
  { id: 'daily', name: '우리들의 일상', description: '현장과 사무실의 소소한 일상을 공유해요', order: 2 },
  { id: 'praise', name: '칭찬합니다', description: '고마운 동료와 멋진 순간을 함께 칭찬해요', order: 3 },
  { id: 'info', name: '정보 공유', description: '업무 팁, 주변 맛집, 유용한 정보를 나눠요', order: 4 },
];

/* -------------------------------------------------------------
 * ROLE & PERMISSION GUARDS (Service layer; matches AuthContext)
 * ------------------------------------------------------------- */
export function isActiveLoungeUser(profile: UserProfile | null | undefined): profile is UserProfile {
  return !!profile && profile.status === 'active';
}

export function isLoungeAdmin(profile: UserProfile | null | undefined): boolean {
  if (!isActiveLoungeUser(profile)) return false;
  return (
    profile.role === 'admin' ||
    EXECUTIVE_POSITIONS.includes(String(profile.position || ''))
  );
}

export function canModifyLoungePost(
  profile: UserProfile | null | undefined,
  post: Pick<LoungePost, 'authorId'>
): boolean {
  if (!isActiveLoungeUser(profile)) return false;
  return isLoungeAdmin(profile) || post.authorId === profile.uid;
}

export function canModifyLoungeComment(
  profile: UserProfile | null | undefined,
  comment: Pick<LoungeComment, 'authorId'>
): boolean {
  if (!isActiveLoungeUser(profile)) return false;
  return isLoungeAdmin(profile) || comment.authorId === profile.uid;
}

function ensureOnline(): void {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('인터넷 연결이 끊겨 처리할 수 없습니다. 연결 상태를 확인한 후 다시 시도해 주세요.');
  }
}

function sanitizeDocId(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

function emitLoungeUpdated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('vamos_lounge_updated'));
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

/* -------------------------------------------------------------
 * AUTHORITATIVE USER VERIFICATION (Read-only from `users`)
 * Prevents arbitrary author name/team/role spoofing at service level
 * ------------------------------------------------------------- */
interface VerifiedActor {
  uid: string;
  name: string;
  team: string;
  position: string;
  role: 'admin' | 'employee';
  isAdmin: boolean;
}

async function verifyActiveActor(actor: UserProfile): Promise<VerifiedActor> {
  if (!actor?.uid) {
    throw new Error('로그인 정보가 확인되지 않습니다. 다시 로그인해 주세요.');
  }
  const snap = await getDoc(doc(db, COLLECTIONS.users, actor.uid));
  if (!snap.exists()) {
    throw new Error('등록된 재직 직원 정보를 확인할 수 없습니다.');
  }
  const data = snap.data() as Record<string, unknown>;
  const status = String(data.status || '');
  if (status !== 'active') {
    throw new Error('승인된 재직 직원만 바모스 라운지를 이용할 수 있습니다.');
  }
  const position = String(data.position || '');
  const role: 'admin' | 'employee' = data.role === 'admin' ? 'admin' : 'employee';
  const isAdmin = role === 'admin' || EXECUTIVE_POSITIONS.includes(position);
  return {
    uid: String(data.uid || snap.id),
    name: String(data.name || actor.name || '직원'),
    team: String(data.team || data.department || ''),
    position,
    role,
    isAdmin,
  };
}

/* -------------------------------------------------------------
 * INDEXED DB & IN-MEMORY MEDIA CACHE (Isolated from Resource Board)
 * ------------------------------------------------------------- */
const IDB_NAME = 'vamos_lounge_media_cache';
const IDB_STORE = 'images';
const memoryMediaCache = new Map<string, string>();

function openMediaIDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(IDB_STORE)) {
          idb.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function getCachedMedia(mediaId: string): Promise<string | null> {
  const mem = memoryMediaCache.get(mediaId);
  if (mem) return mem;

  const idb = await openMediaIDB();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(mediaId);
      req.onsuccess = () => {
        const val = typeof req.result === 'string' ? req.result : null;
        if (val) memoryMediaCache.set(mediaId, val);
        resolve(val);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function setCachedMedia(mediaId: string, dataUrl: string): Promise<void> {
  memoryMediaCache.set(mediaId, dataUrl);
  const idb = await openMediaIDB();
  if (!idb) return;
  try {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(dataUrl, mediaId);
  } catch {
    // non-fatal cache write failure
  }
}

async function removeCachedMedia(mediaId: string): Promise<void> {
  memoryMediaCache.delete(mediaId);
  const idb = await openMediaIDB();
  if (!idb) return;
  try {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(mediaId);
  } catch {
    // ignore
  }
}

export function extractLoungeMediaId(ref: string): string | null {
  if (typeof ref !== 'string') return null;
  if (ref.startsWith(LOUNGE_MEDIA_REF_PREFIX)) {
    const id = ref.slice(LOUNGE_MEDIA_REF_PREFIX.length).trim();
    return id || null;
  }
  return null;
}

export function isLoungeMediaRef(ref: string): boolean {
  return !!extractLoungeMediaId(ref);
}

/* -------------------------------------------------------------
 * IMAGE VALIDATION & COMPRESSION
 * ------------------------------------------------------------- */
export function validateLoungeImageFile(file: File): { valid: boolean; error?: string } {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const validExt = ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext);

  if (!LOUNGE_ALLOWED_IMAGE_TYPES.includes(mime) && !validExt) {
    return {
      valid: false,
      error: `지원하지 않는 이미지 형식입니다 (${file.name}). JPG, PNG, WEBP, GIF 파일만 첨부할 수 있습니다.`,
    };
  }
  if (mime === 'image/svg+xml' || ext === 'svg') {
    return {
      valid: false,
      error: '보안상 SVG 파일은 업로드할 수 없습니다.',
    };
  }
  if (file.size > LOUNGE_MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `이미지 용량이 15MB 제한을 초과했습니다 (${file.name}).`,
    };
  }
  return { valid: true };
}

export interface CompressedLoungeImage {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  dataUrl: string;
}

export async function compressLoungeImage(file: File): Promise<CompressedLoungeImage> {
  const check = validateLoungeImageFile(file);
  if (!check.valid) throw new Error(check.error);

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`이미지를 읽지 못했습니다 (${file.name}).`));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`이미지 형식을 해석할 수 없습니다 (${file.name}).`));
    image.src = rawDataUrl;
  });

  const attempts = [
    { maxWidth: 1440, quality: 0.82 },
    { maxWidth: 1280, quality: 0.76 },
    { maxWidth: 1080, quality: 0.68 },
    { maxWidth: 880, quality: 0.58 },
    { maxWidth: 720, quality: 0.48 },
  ];

  for (const attempt of attempts) {
    const scale = img.width > attempt.maxWidth ? attempt.maxWidth / img.width : 1;
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('이미지 처리 환경을 초기화하지 못했습니다.');
    // Fill white background so transparent PNGs don't turn black in JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', attempt.quality);
    if (dataUrl.length <= MAX_COMPRESSED_DATA_URL_LENGTH) {
      const approxBytes = Math.round((dataUrl.length * 3) / 4);
      return {
        fileName: file.name,
        mimeType: 'image/jpeg',
        sizeBytes: approxBytes,
        width,
        height,
        dataUrl,
      };
    }
  }

  throw new Error(`이미지 압축 후에도 용량 제한을 초과했습니다 (${file.name}). 다른 이미지를 선택해 주세요.`);
}

/* -------------------------------------------------------------
 * CHUNKED MEDIA UPLOAD / RETRIEVAL / ROLLBACK (`lounge_media`)
 * ------------------------------------------------------------- */
export interface LoungeUploadProgress {
  phase: 'compressing' | 'uploading' | 'saving';
  currentIndex: number;
  totalCount: number;
  percent: number;
  fileName?: string;
}

function getMediaMetaRef(mediaId: string): DocumentReference {
  return doc(db, COLLECTIONS.media, `lmeta_${sanitizeDocId(mediaId)}`);
}

function getMediaChunkRef(mediaId: string, chunkIndex: number): DocumentReference {
  return doc(db, COLLECTIONS.media, `lchunk_${sanitizeDocId(mediaId)}_${chunkIndex}`);
}

async function deleteDocRefsBatched(refs: DocumentReference[]): Promise<void> {
  if (refs.length === 0) return;
  for (let i = 0; i < refs.length; i += MAX_BATCH_OPS) {
    const slice = refs.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    slice.forEach((r) => batch.delete(r));
    await batch.commit();
  }
}

async function uploadSingleLoungeMedia(
  compressed: CompressedLoungeImage,
  postId: string,
  authorId: string,
  trackedRefs: DocumentReference[],
  trackedMediaIds: string[],
  onChunkProgress?: (pct: number) => void
): Promise<string> {
  const mediaId = `lm_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const totalChunks = Math.ceil(compressed.dataUrl.length / MEDIA_CHUNK_SIZE_CHARS);
  const nowIso = new Date().toISOString();

  for (let idx = 0; idx < totalChunks; idx++) {
    const start = idx * MEDIA_CHUNK_SIZE_CHARS;
    const chunkData = compressed.dataUrl.substring(start, start + MEDIA_CHUNK_SIZE_CHARS);
    const chunkRef = getMediaChunkRef(mediaId, idx);
    // Track before awaiting so failed partial writes can also be swept if committed
    trackedRefs.push(chunkRef);
    await setDoc(chunkRef, {
      id: chunkRef.id,
      kind: 'chunk',
      mediaId,
      postId,
      authorId,
      chunkIndex: idx,
      totalChunks,
      data: chunkData,
      createdAt: nowIso,
    });
    onChunkProgress?.(Math.round(((idx + 1) / totalChunks) * 100));
  }

  const metaRef = getMediaMetaRef(mediaId);
  trackedRefs.push(metaRef);
  const metaPayload: LoungeMediaMeta = {
    id: mediaId,
    kind: 'meta',
    postId,
    authorId,
    fileName: compressed.fileName,
    mimeType: compressed.mimeType,
    sizeBytes: compressed.sizeBytes,
    width: compressed.width,
    height: compressed.height,
    totalChunks,
    createdAt: nowIso,
    createdAtServer: serverTimestamp(),
  };
  await setDoc(metaRef, metaPayload);

  trackedMediaIds.push(mediaId);
  await setCachedMedia(mediaId, compressed.dataUrl);
  return `${LOUNGE_MEDIA_REF_PREFIX}${mediaId}`;
}

export async function getLoungeMediaDataUrl(mediaRefOrId: string): Promise<string> {
  const mediaId = extractLoungeMediaId(mediaRefOrId) || mediaRefOrId;
  if (!mediaId) {
    throw new Error('유효하지 않은 이미지 식별자입니다.');
  }

  const cached = await getCachedMedia(mediaId);
  if (cached) return cached;

  const metaSnap = await getDoc(getMediaMetaRef(mediaId));
  if (!metaSnap.exists()) {
    throw new Error('이미지 정보를 찾을 수 없습니다.');
  }
  const meta = metaSnap.data() as LoungeMediaMeta;
  const totalChunks = Math.max(1, Number(meta.totalChunks || 1));

  const chunkSnaps = await Promise.all(
    Array.from({ length: totalChunks }, (_, idx) => getDoc(getMediaChunkRef(mediaId, idx)))
  );

  const missing = chunkSnaps.some((s) => !s.exists());
  if (missing) {
    throw new Error('이미지 데이터가 손상되었거나 일부 누락되었습니다.');
  }

  const fullDataUrl = chunkSnaps
    .map((s) => String(s.data()?.data || ''))
    .join('');

  if (!fullDataUrl.startsWith('data:image/')) {
    throw new Error('올바르지 않은 이미지 데이터 형식입니다.');
  }

  await setCachedMedia(mediaId, fullDataUrl);
  return fullDataUrl;
}

async function cleanupMediaByIds(mediaIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(mediaIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const refsToDelete: DocumentReference[] = [];
  for (const mediaId of uniqueIds) {
    try {
      const metaSnap = await getDoc(getMediaMetaRef(mediaId));
      const totalChunks = metaSnap.exists()
        ? Math.max(1, Number(metaSnap.data()?.totalChunks || 1))
        : 1;
      for (let idx = 0; idx < totalChunks; idx++) {
        refsToDelete.push(getMediaChunkRef(mediaId, idx));
      }
      refsToDelete.push(getMediaMetaRef(mediaId));
    } catch {
      refsToDelete.push(getMediaMetaRef(mediaId));
    }
    await removeCachedMedia(mediaId);
  }

  await deleteDocRefsBatched(refsToDelete);
}

/* -------------------------------------------------------------
 * CATEGORIES (`lounge_categories` - deterministic initial IDs)
 * ------------------------------------------------------------- */
function normalizeCategoryDoc(id: string, data: Record<string, unknown>): LoungeCategory {
  const createdAt = resolveTimestampIso(data.createdAtServer, String(data.createdAt || ''));
  return {
    id,
    name: String(data.name || ''),
    description: data.description ? String(data.description) : '',
    order: Number(data.order ?? 99),
    isActive: data.isActive !== false,
    isSystem: Boolean(data.isSystem),
    createdAt,
    updatedAt: data.updatedAtServer
      ? resolveTimestampIso(data.updatedAtServer, String(data.updatedAt || createdAt))
      : data.updatedAt
      ? String(data.updatedAt)
      : undefined,
  };
}

let seedingPromise: Promise<void> | null = null;

export async function ensureInitialLoungeCategories(): Promise<void> {
  if (seedingPromise) return seedingPromise;

  seedingPromise = (async () => {
    try {
      const snap = await getDocs(collection(db, COLLECTIONS.categories));
      const existingIds = new Set(snap.docs.map((d) => d.id));
      const missing = INITIAL_LOUNGE_CATEGORIES.filter((c) => !existingIds.has(c.id));
      if (missing.length === 0) return;

      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);
      missing.forEach((cat) => {
        batch.set(doc(db, COLLECTIONS.categories, cat.id), {
          id: cat.id,
          name: cat.name,
          description: cat.description,
          order: cat.order,
          isActive: true,
          isSystem: true,
          createdAt: nowIso,
          createdAtServer: serverTimestamp(),
          updatedAt: nowIso,
          updatedAtServer: serverTimestamp(),
        });
      });
      await batch.commit();
    } catch (err) {
      console.warn('ensureInitialLoungeCategories failed:', err);
    } finally {
      seedingPromise = null;
    }
  })();

  return seedingPromise;
}

export async function getLoungeCategories(includeInactive = false): Promise<LoungeCategory[]> {
  await ensureInitialLoungeCategories();
  const snap = await getDocs(collection(db, COLLECTIONS.categories));
  return snap.docs
    .map((d) => normalizeCategoryDoc(d.id, d.data() as Record<string, unknown>))
    .filter((c) => includeInactive || c.isActive)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ko'));
}

export async function createLoungeCategory(
  input: { name: string; description?: string; order?: number },
  actor: UserProfile
): Promise<LoungeCategory> {
  ensureOnline();
  const verified = await verifyActiveActor(actor);
  if (!verified.isAdmin) {
    throw new Error('카테고리는 관리자만 추가할 수 있습니다.');
  }
  const name = input.name.trim();
  if (!name) throw new Error('카테고리 이름을 입력해 주세요.');
  if (name.length > 20) throw new Error('카테고리 이름은 20자 이하로 입력해 주세요.');
  if (name === '전체 게시글') {
    throw new Error('"전체 게시글"은 통합 조회 탭 전용 이름입니다.');
  }

  const existing = await getLoungeCategories(true);
  if (existing.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) {
    throw new Error('이미 같은 이름의 카테고리가 존재합니다.');
  }

  const maxOrder = existing.reduce((max, c) => Math.max(max, c.order || 0), 0);
  const id = `cat_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const nowIso = new Date().toISOString();
  const payload = {
    id,
    name,
    description: (input.description || '').trim(),
    order: typeof input.order === 'number' ? input.order : maxOrder + 1,
    isActive: true,
    isSystem: false,
    createdAt: nowIso,
    createdAtServer: serverTimestamp(),
    updatedAt: nowIso,
    updatedAtServer: serverTimestamp(),
  };

  await setDoc(doc(db, COLLECTIONS.categories, id), payload);
  emitLoungeUpdated();
  return normalizeCategoryDoc(id, payload);
}

export async function updateLoungeCategory(
  categoryId: string,
  patch: { name?: string; description?: string; order?: number; isActive?: boolean },
  actor: UserProfile
): Promise<LoungeCategory> {
  ensureOnline();
  const verified = await verifyActiveActor(actor);
  if (!verified.isAdmin) {
    throw new Error('카테고리는 관리자만 수정할 수 있습니다.');
  }

  const ref = doc(db, COLLECTIONS.categories, categoryId);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    throw new Error('수정할 카테고리를 찾을 수 없습니다.');
  }
  const existing = normalizeCategoryDoc(snap.id, snap.data() as Record<string, unknown>);

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName) throw new Error('카테고리 이름을 입력해 주세요.');
  if (nextName.length > 20) throw new Error('카테고리 이름은 20자 이하로 입력해 주세요.');
  if (nextName === '전체 게시글') {
    throw new Error('"전체 게시글"은 통합 조회 탭 전용 이름입니다.');
  }

  const allCats = await getLoungeCategories(true);
  if (
    allCats.some(
      (c) => c.id !== categoryId && c.name.trim().toLowerCase() === nextName.toLowerCase()
    )
  ) {
    throw new Error('이미 같은 이름의 카테고리가 존재합니다.');
  }

  const nowIso = new Date().toISOString();
  const updateData = {
    name: nextName,
    description:
      patch.description !== undefined ? patch.description.trim() : existing.description || '',
    order: typeof patch.order === 'number' ? patch.order : existing.order,
    isActive: patch.isActive !== undefined ? patch.isActive : existing.isActive,
    updatedAt: nowIso,
    updatedAtServer: serverTimestamp(),
  };

  await updateDoc(ref, updateData);
  emitLoungeUpdated();
  return { ...existing, ...updateData };
}

/* -------------------------------------------------------------
 * POSTS CRUD (`lounge_posts`)
 * ------------------------------------------------------------- */
function normalizePostDoc(id: string, data: Record<string, unknown>): LoungePost {
  const createdAt = resolveTimestampIso(data.createdAtServer, String(data.createdAt || ''));
  const updatedAt = data.updatedAtServer
    ? resolveTimestampIso(data.updatedAtServer, String(data.updatedAt || createdAt))
    : String(data.updatedAt || createdAt);

  return {
    postId: String(data.postId || id),
    categoryId: String(data.categoryId || 'free'),
    categoryNameSnapshot: data.categoryNameSnapshot ? String(data.categoryNameSnapshot) : undefined,
    authorId: String(data.authorId || ''),
    authorName: String(data.authorName || ''),
    authorTeam: String(data.authorTeam || ''),
    authorPosition: data.authorPosition ? String(data.authorPosition) : '',
    title: String(data.title || ''),
    content: String(data.content || ''),
    imageUrls: Array.isArray(data.imageUrls)
      ? data.imageUrls.map((u) => String(u)).filter(Boolean)
      : [],
    likeCount: Number(data.likeCount || 0),
    commentCount: Number(data.commentCount || 0),
    isPinned: Boolean(data.isPinned),
    status: data.status === 'hidden' ? 'hidden' : 'published',
    isEdited: Boolean(data.isEdited),
    createdAt,
    updatedAt,
  };
}

export async function getLoungePosts(
  viewer: UserProfile,
  maxItems = 150
): Promise<LoungePost[]> {
  const includeHidden = isLoungeAdmin(viewer);
  const q = query(
    collection(db, COLLECTIONS.posts),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => normalizePostDoc(d.id, d.data() as Record<string, unknown>))
    .filter((p) => includeHidden || p.status !== 'hidden');
}

export async function getLoungePostById(postId: string): Promise<LoungePost | null> {
  const snap = await getDoc(doc(db, COLLECTIONS.posts, postId));
  if (!snap.exists()) return null;
  return normalizePostDoc(snap.id, snap.data() as Record<string, unknown>);
}

export function computeLoungePopularityScore(post: Pick<LoungePost, 'likeCount' | 'commentCount' | 'createdAt'>): number {
  const engagement = (post.likeCount || 0) * 2 + (post.commentCount || 0) * 3;
  const createdMs = new Date(post.createdAt).getTime();
  const ageDays = Number.isNaN(createdMs)
    ? 0
    : Math.max(0, (Date.now() - createdMs) / (1000 * 60 * 60 * 24));
  // Gentle decay so older popular posts remain competitive while fresh engagement surfaces
  return engagement / Math.pow(ageDays + 2, 0.6);
}

export interface CreateLoungePostInput {
  categoryId: string;
  title: string;
  content: string;
  imageFiles: File[];
}

export async function createLoungePost(
  input: CreateLoungePostInput,
  actor: UserProfile,
  onProgress?: (progress: LoungeUploadProgress) => void
): Promise<LoungePost> {
  ensureOnline();
  const verified = await verifyActiveActor(actor);

  const title = input.title.trim();
  const content = input.content.trim();
  const categoryId = input.categoryId.trim();
  const imageFiles = input.imageFiles || [];

  if (!categoryId) throw new Error('카테고리를 선택해 주세요.');
  if (!title) throw new Error('게시물 제목을 입력해 주세요.');
  if (title.length > 100) throw new Error('제목은 100자 이하로 입력해 주세요.');
  if (!content) throw new Error('게시물 내용을 입력해 주세요.');
  if (content.length > 5000) throw new Error('내용은 5,000자 이하로 입력해 주세요.');
  if (imageFiles.length > LOUNGE_MAX_IMAGES) {
    throw new Error(`사진은 최대 ${LOUNGE_MAX_IMAGES}장까지 첨부할 수 있습니다.`);
  }

  // Validate category exists & active
  const categories = await getLoungeCategories(false);
  const category = categories.find((c) => c.id === categoryId);
  if (!category) {
    throw new Error('선택한 카테고리를 사용할 수 없습니다. 다시 선택해 주세요.');
  }

  // Step 1: Compress all images BEFORE writing anything to Firestore
  const compressedImages: CompressedLoungeImage[] = [];
  for (let i = 0; i < imageFiles.length; i++) {
    onProgress?.({
      phase: 'compressing',
      currentIndex: i + 1,
      totalCount: imageFiles.length,
      percent: Math.round(((i + 1) / Math.max(1, imageFiles.length)) * 30),
      fileName: imageFiles[i].name,
    });
    compressedImages.push(await compressLoungeImage(imageFiles[i]));
  }

  const postId = `lpost_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const uploadedDocRefs: DocumentReference[] = [];
  const uploadedMediaIds: string[] = [];
  const imageUrls: string[] = [];

  try {
    // Step 2: Upload each image into isolated `lounge_media` chunks
    for (let i = 0; i < compressedImages.length; i++) {
      const refUrl = await uploadSingleLoungeMedia(
        compressedImages[i],
        postId,
        verified.uid,
        uploadedDocRefs,
        uploadedMediaIds,
        (chunkPct) => {
          const basePct = 30 + (i / Math.max(1, compressedImages.length)) * 60;
          const stepPct = (chunkPct / 100) * (60 / Math.max(1, compressedImages.length));
          onProgress?.({
            phase: 'uploading',
            currentIndex: i + 1,
            totalCount: compressedImages.length,
            percent: Math.min(92, Math.round(basePct + stepPct)),
            fileName: compressedImages[i].fileName,
          });
        }
      );
      imageUrls.push(refUrl);
    }

    // Step 3: Save post document
    onProgress?.({
      phase: 'saving',
      currentIndex: compressedImages.length,
      totalCount: compressedImages.length,
      percent: 96,
    });

    const nowIso = new Date().toISOString();
    const payload = {
      postId,
      categoryId: category.id,
      categoryNameSnapshot: category.name,
      authorId: verified.uid,
      authorName: verified.name,
      authorTeam: verified.team,
      authorPosition: verified.position,
      title,
      content,
      imageUrls,
      likeCount: 0,
      commentCount: 0,
      isPinned: false,
      status: 'published' as LoungePostStatus,
      isEdited: false,
      createdAt: nowIso,
      createdAtServer: serverTimestamp(),
      updatedAt: nowIso,
      updatedAtServer: serverTimestamp(),
    };

    await setDoc(doc(db, COLLECTIONS.posts, postId), payload);
    onProgress?.({
      phase: 'saving',
      currentIndex: compressedImages.length,
      totalCount: compressedImages.length,
      percent: 100,
    });

    emitLoungeUpdated();
    return normalizePostDoc(postId, payload);
  } catch (err) {
    // Rollback ALL created media chunks & meta docs so no broken/orphaned data remains
    if (uploadedDocRefs.length > 0) {
      await deleteDocRefsBatched(uploadedDocRefs).catch((cleanupErr) => {
        console.warn('Rollback cleanup failed for lounge_media:', cleanupErr);
      });
    }
    for (const id of uploadedMediaIds) {
      await removeCachedMedia(id);
    }
    throw err instanceof Error
      ? new Error(`게시물 등록에 실패하여 업로드된 임시 사진 데이터를 정리했습니다. (${err.message})`)
      : new Error('게시물 등록에 실패하여 업로드된 임시 사진 데이터를 정리했습니다.');
  }
}

export interface UpdateLoungePostInput {
  categoryId: string;
  title: string;
  content: string;
  keptImageUrls: string[];
  newImageFiles: File[];
}

export async function updateLoungePost(
  postId: string,
  input: UpdateLoungePostInput,
  actor: UserProfile,
  onProgress?: (progress: LoungeUploadProgress) => void
): Promise<LoungePost> {
  ensureOnline();
  const verified = await verifyActiveActor(actor);
  const existing = await getLoungePostById(postId);
  if (!existing) throw new Error('수정할 게시물을 찾을 수 없습니다.');

  if (!verified.isAdmin && existing.authorId !== verified.uid) {
    throw new Error('본인이 작성한 게시물만 수정할 수 있습니다.');
  }

  const title = input.title.trim();
  const content = input.content.trim();
  const categoryId = input.categoryId.trim();
  const keptUrls = input.keptImageUrls.filter((u) => existing.imageUrls.includes(u));
  const newFiles = input.newImageFiles || [];

  if (!categoryId) throw new Error('카테고리를 선택해 주세요.');
  if (!title) throw new Error('게시물 제목을 입력해 주세요.');
  if (title.length > 100) throw new Error('제목은 100자 이하로 입력해 주세요.');
  if (!content) throw new Error('게시물 내용을 입력해 주세요.');
  if (content.length > 5000) throw new Error('내용은 5,000자 이하로 입력해 주세요.');
  if (keptUrls.length + newFiles.length > LOUNGE_MAX_IMAGES) {
    throw new Error(`사진은 최대 ${LOUNGE_MAX_IMAGES}장까지 첨부할 수 있습니다.`);
  }

  const allCategories = await getLoungeCategories(true);
  const category = allCategories.find((c) => c.id === categoryId);
  if (!category) throw new Error('선택한 카테고리를 찾을 수 없습니다.');

  // Compress new files before uploading
  const compressedNew: CompressedLoungeImage[] = [];
  for (let i = 0; i < newFiles.length; i++) {
    onProgress?.({
      phase: 'compressing',
      currentIndex: i + 1,
      totalCount: newFiles.length,
      percent: Math.round(((i + 1) / Math.max(1, newFiles.length)) * 30),
      fileName: newFiles[i].name,
    });
    compressedNew.push(await compressLoungeImage(newFiles[i]));
  }

  const uploadedDocRefs: DocumentReference[] = [];
  const uploadedMediaIds: string[] = [];
  const addedUrls: string[] = [];

  try {
    for (let i = 0; i < compressedNew.length; i++) {
      const refUrl = await uploadSingleLoungeMedia(
        compressedNew[i],
        postId,
        existing.authorId,
        uploadedDocRefs,
        uploadedMediaIds,
        (chunkPct) => {
          const basePct = 30 + (i / Math.max(1, compressedNew.length)) * 60;
          const stepPct = (chunkPct / 100) * (60 / Math.max(1, compressedNew.length));
          onProgress?.({
            phase: 'uploading',
            currentIndex: i + 1,
            totalCount: compressedNew.length,
            percent: Math.min(92, Math.round(basePct + stepPct)),
            fileName: compressedNew[i].fileName,
          });
        }
      );
      addedUrls.push(refUrl);
    }

    onProgress?.({
      phase: 'saving',
      currentIndex: compressedNew.length,
      totalCount: compressedNew.length,
      percent: 96,
    });

    const nextImageUrls = [...keptUrls, ...addedUrls];
    const nowIso = new Date().toISOString();
    const patch = {
      categoryId: category.id,
      categoryNameSnapshot: category.name,
      title,
      content,
      imageUrls: nextImageUrls,
      isEdited: true,
      updatedAt: nowIso,
      updatedAtServer: serverTimestamp(),
    };

    await updateDoc(doc(db, COLLECTIONS.posts, postId), patch);

    // After update succeeds, remove deleted media from `lounge_media`
    const removedMediaIds = existing.imageUrls
      .filter((u) => !keptUrls.includes(u))
      .map((u) => extractLoungeMediaId(u))
      .filter((id): id is string => !!id);
    if (removedMediaIds.length > 0) {
      await cleanupMediaByIds(removedMediaIds).catch((err) => {
        console.warn('Removed media cleanup warning:', err);
      });
    }

    onProgress?.({
      phase: 'saving',
      currentIndex: compressedNew.length,
      totalCount: compressedNew.length,
      percent: 100,
    });

    emitLoungeUpdated();
    return normalizePostDoc(postId, { ...existing, ...patch });
  } catch (err) {
    if (uploadedDocRefs.length > 0) {
      await deleteDocRefsBatched(uploadedDocRefs).catch(() => {});
    }
    for (const id of uploadedMediaIds) {
      await removeCachedMedia(id);
    }
    throw err instanceof Error
      ? new Error(`게시물 수정에 실패하여 새로 업로드된 임시 사진을 정리했습니다. (${err.message})`)
      : new Error('게시물 수정에 실패하여 새로 업로드된 임시 사진을 정리했습니다.');
  }
}

export async function togglePinLoungePost(
  postId: string,
  isPinned: boolean,
  actor: UserProfile
): Promise<void> {
  ensureOnline();
  const verified = await verifyActiveActor(actor);
  if (!verified.isAdmin) {
    throw new Error('게시물 상단 고정은 관리자만 설정할 수 있습니다.');
  }
  await updateDoc(doc(db, COLLECTIONS.posts, postId), {
    isPinned,
    updatedAt: new Date().toISOString(),
    updatedAtServer: serverTimestamp(),
  });
  emitLoungeUpdated();
}

export async function setLoungePostStatus(
  postId: string,
  status: LoungePostStatus,
  actor: UserProfile
): Promise<void> {
  ensureOnline();
  const verified = await verifyActiveActor(actor);
  if (!verified.isAdmin) {
    throw new Error('게시물 숨김/복구는 관리자만 처리할 수 있습니다.');
  }
  await updateDoc(doc(db, COLLECTIONS.posts, postId), {
    status,
    updatedAt: new Date().toISOString(),
    updatedAtServer: serverTimestamp(),
  });
  emitLoungeUpdated();
}

export async function deleteLoungePost(postId: string, actor: UserProfile): Promise<void> {
  ensureOnline();
  const verified = await verifyActiveActor(actor);
  const existing = await getLoungePostById(postId);
  if (!existing) throw new Error('삭제할 게시물을 찾을 수 없습니다.');
  if (!verified.isAdmin && existing.authorId !== verified.uid) {
    throw new Error('본인이 작성한 게시물만 삭제할 수 있습니다.');
  }

  const [commentSnap, reactionSnap, mediaSnap] = await Promise.all([
    getDocs(query(collection(db, COLLECTIONS.comments), where('postId', '==', postId))),
    getDocs(query(collection(db, COLLECTIONS.reactions), where('postId', '==', postId))),
    getDocs(query(collection(db, COLLECTIONS.media), where('postId', '==', postId))),
  ]);

  const refMap = new Map<string, DocumentReference>();
  commentSnap.docs.forEach((d) => refMap.set(d.ref.path, d.ref));
  reactionSnap.docs.forEach((d) => refMap.set(d.ref.path, d.ref));
  mediaSnap.docs.forEach((d) => refMap.set(d.ref.path, d.ref));
  refMap.set(doc(db, COLLECTIONS.posts, postId).path, doc(db, COLLECTIONS.posts, postId));

  // Clear local caches for connected media
  const mediaIdsToClear = new Set<string>();
  existing.imageUrls.forEach((u) => {
    const id = extractLoungeMediaId(u);
    if (id) mediaIdsToClear.add(id);
  });
  mediaSnap.docs.forEach((d) => {
    const mid = d.data()?.mediaId || d.data()?.id;
    if (typeof mid === 'string' && d.data()?.kind === 'meta') {
      mediaIdsToClear.add(mid);
    }
  });

  await deleteDocRefsBatched(Array.from(refMap.values()));

  for (const mediaId of mediaIdsToClear) {
    await removeCachedMedia(mediaId);
  }

  emitLoungeUpdated();
}

/* -------------------------------------------------------------
 * REACTIONS (`lounge_reactions` - 1 like per employee per post)
 * ------------------------------------------------------------- */
export async function getMyLoungeReactionPostIds(userId: string): Promise<Set<string>> {
  if (!userId) return new Set();
  const snap = await getDocs(
    query(collection(db, COLLECTIONS.reactions), where('userId', '==', userId))
  );
  return new Set(snap.docs.map((d) => String(d.data().postId || '')));
}

export async function toggleLoungeReaction(
  postId: string,
  actor: UserProfile
): Promise<{ reacted: boolean; likeCount: number }> {
  ensureOnline();
  const verified = await verifyActiveActor(actor);

  const reactionId = `${sanitizeDocId(postId)}__${sanitizeDocId(verified.uid)}`;
  const postRef = doc(db, COLLECTIONS.posts, postId);
  const reactionRef = doc(db, COLLECTIONS.reactions, reactionId);

  const result = await runTransaction(db, async (tx) => {
    const [postSnap, reactionSnap] = await Promise.all([tx.get(postRef), tx.get(reactionRef)]);
    if (!postSnap.exists()) {
      throw new Error('게시물을 찾을 수 없습니다.');
    }
    const postData = postSnap.data();
    if (postData.status === 'hidden' && !verified.isAdmin) {
      throw new Error('숨김 처리된 게시물에는 공감할 수 없습니다.');
    }
    const currentCount = Number(postData.likeCount || 0);

    if (reactionSnap.exists()) {
      tx.delete(reactionRef);
      const nextCount = Math.max(0, currentCount - 1);
      tx.update(postRef, { likeCount: nextCount });
      return { reacted: false, likeCount: nextCount };
    }

    const nowIso = new Date().toISOString();
    tx.set(reactionRef, {
      id: reactionId,
      postId,
      userId: verified.uid,
      userName: verified.name,
      userTeam: verified.team,
      userPosition: verified.position,
      createdAt: nowIso,
      createdAtServer: serverTimestamp(),
    });
    const nextCount = currentCount + 1;
    tx.update(postRef, { likeCount: nextCount });
    return { reacted: true, likeCount: nextCount };
  });

  emitLoungeUpdated();
  return result;
}

/* -------------------------------------------------------------
 * COMMENTS (`lounge_comments`)
 * ------------------------------------------------------------- */
function normalizeCommentDoc(id: string, data: Record<string, unknown>): LoungeComment {
  const createdAt = resolveTimestampIso(data.createdAtServer, String(data.createdAt || ''));
  return {
    id,
    postId: String(data.postId || ''),
    authorId: String(data.authorId || ''),
    authorName: String(data.authorName || ''),
    authorTeam: String(data.authorTeam || ''),
    authorPosition: data.authorPosition ? String(data.authorPosition) : '',
    content: String(data.content || ''),
    isEdited: Boolean(data.isEdited),
    createdAt,
    updatedAt: data.updatedAtServer
      ? resolveTimestampIso(data.updatedAtServer, String(data.updatedAt || createdAt))
      : data.updatedAt
      ? String(data.updatedAt)
      : undefined,
  };
}

export async function getLoungeComments(postId: string): Promise<LoungeComment[]> {
  const snap = await getDocs(
    query(collection(db, COLLECTIONS.comments), where('postId', '==', postId))
  );
  return snap.docs
    .map((d) => normalizeCommentDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function addLoungeComment(
  postId: string,
  content: string,
  actor: UserProfile
): Promise<LoungeComment> {
  ensureOnline();
  const verified = await verifyActiveActor(actor);

  const trimmed = content.trim();
  if (!trimmed) throw new Error('댓글 내용을 입력해 주세요.');
  if (trimmed.length > 1000) throw new Error('댓글은 1,000자 이하로 입력해 주세요.');

  const commentId = `lcom_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const nowIso = new Date().toISOString();
  const postRef = doc(db, COLLECTIONS.posts, postId);
  const commentRef = doc(db, COLLECTIONS.comments, commentId);

  await runTransaction(db, async (tx) => {
    const postSnap = await tx.get(postRef);
    if (!postSnap.exists()) {
      throw new Error('게시물을 찾을 수 없습니다.');
    }
    if (postSnap.data().status === 'hidden' && !verified.isAdmin) {
      throw new Error('숨김 처리된 게시물에는 댓글을 작성할 수 없습니다.');
    }
    tx.set(commentRef, {
      id: commentId,
      postId,
      authorId: verified.uid,
      authorName: verified.name,
      authorTeam: verified.team,
      authorPosition: verified.position,
      content: trimmed,
      isEdited: false,
      createdAt: nowIso,
      createdAtServer: serverTimestamp(),
      updatedAt: nowIso,
      updatedAtServer: serverTimestamp(),
    });
    tx.update(postRef, { commentCount: increment(1) });
  });

  emitLoungeUpdated();
  return {
    id: commentId,
    postId,
    authorId: verified.uid,
    authorName: verified.name,
    authorTeam: verified.team,
    authorPosition: verified.position,
    content: trimmed,
    isEdited: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function updateLoungeComment(
  commentId: string,
  content: string,
  actor: UserProfile
): Promise<LoungeComment> {
  ensureOnline();
  const verified = await verifyActiveActor(actor);
  const trimmed = content.trim();
  if (!trimmed) throw new Error('댓글 내용을 입력해 주세요.');
  if (trimmed.length > 1000) throw new Error('댓글은 1,000자 이하로 입력해 주세요.');

  const ref = doc(db, COLLECTIONS.comments, commentId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('수정할 댓글을 찾을 수 없습니다.');

  const existing = normalizeCommentDoc(snap.id, snap.data() as Record<string, unknown>);
  if (!verified.isAdmin && existing.authorId !== verified.uid) {
    throw new Error('본인이 작성한 댓글만 수정할 수 있습니다.');
  }

  const nowIso = new Date().toISOString();
  await updateDoc(ref, {
    content: trimmed,
    isEdited: true,
    updatedAt: nowIso,
    updatedAtServer: serverTimestamp(),
  });

  emitLoungeUpdated();
  return { ...existing, content: trimmed, isEdited: true, updatedAt: nowIso };
}

export async function deleteLoungeComment(
  commentId: string,
  postId: string,
  actor: UserProfile
): Promise<void> {
  ensureOnline();
  const verified = await verifyActiveActor(actor);
  const commentRef = doc(db, COLLECTIONS.comments, commentId);
  const postRef = doc(db, COLLECTIONS.posts, postId);

  await runTransaction(db, async (tx) => {
    const [commentSnap, postSnap] = await Promise.all([tx.get(commentRef), tx.get(postRef)]);
    if (!commentSnap.exists()) return;
    const existing = normalizeCommentDoc(
      commentSnap.id,
      commentSnap.data() as Record<string, unknown>
    );
    if (!verified.isAdmin && existing.authorId !== verified.uid) {
      throw new Error('이 댓글을 삭제할 권한이 없습니다.');
    }
    tx.delete(commentRef);
    if (postSnap.exists()) {
      const currentCount = Number(postSnap.data().commentCount || 0);
      tx.update(postRef, { commentCount: Math.max(0, currentCount - 1) });
    }
  });

  emitLoungeUpdated();
}

