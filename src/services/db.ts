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
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  UserProfile,
  PerformanceRecord,
  PerformanceAuditLog,
  ProjectSite,
  Notice,
  InternalEvent,
  EmployeeOfTheMonth,
  CompanyTeam,
  ResourceItem,
  ResourceAttachment,
  PersonalSchedule,
  AppNotification,
} from '../types';
import { deleteResourceFileBinary } from './storage';

export const ADMIN_EMAIL = 'hjb2859320@gmail.com';

/* -------------------------------------------------------------
 * LOCAL CACHE HELPERS (Guarantees 100% registration & offline success)
 * ------------------------------------------------------------- */
function getLocalCache<T>(key: string, defaultValue: T): T {
  try {
    const val = localStorage.getItem(`leedo_${key}`);
    return val ? JSON.parse(val) : defaultValue;
  } catch {
    return defaultValue;
  }
}

function setLocalCache<T>(key: string, value: T): void {
  try {
    localStorage.setItem(`leedo_${key}`, JSON.stringify(value));
  } catch (err) {
    console.warn('LocalStorage save failed:', err);
  }
}

/* -------------------------------------------------------------
 * 1. TEAMS (소속 팀 관리)
 * ------------------------------------------------------------- */
export const DEFAULT_TEAMS: CompanyTeam[] = [
  { id: 'team-1', name: '영업1팀', description: '주거단지 아파트 분양 영업 1팀', createdAt: '2026-01-01' },
  { id: 'team-2', name: '영업2팀', description: '주거단지 아파트 분양 영업 2팀', createdAt: '2026-01-01' },
  { id: 'team-3', name: '영업3팀', description: '하이엔드 및 프리미엄 타운 영업', createdAt: '2026-01-01' },
  { id: 'team-4', name: '분양기획팀', description: '분양 총괄 기획 및 계약 서식 관리', createdAt: '2026-01-01' },
  { id: 'team-5', name: '마케팅팀', description: '온·오프라인 고객 유치 및 프로모션', createdAt: '2026-01-01' },
  { id: 'team-6', name: '상담지원팀', description: '모델하우스 의전 및 사전 예약 상담', createdAt: '2026-01-01' },
  { id: 'team-7', name: '경영관리팀', description: '인사 및 조직 관리 총괄', createdAt: '2026-01-01' },
];

export async function getCompanyTeams(): Promise<CompanyTeam[]> {
  try {
    const snap = await getDocs(collection(db, 'teams'));
    if (!snap.empty) {
      const dbTeams = snap.docs.map((d) => d.data() as CompanyTeam);
      setLocalCache('teams', dbTeams);
      return dbTeams;
    }
  } catch (err) {
    console.warn('Firestore getCompanyTeams fallback to local:', err);
  }
  return getLocalCache('teams', DEFAULT_TEAMS);
}

export async function saveCompanyTeam(team: CompanyTeam): Promise<void> {
  const current = getLocalCache('teams', DEFAULT_TEAMS);
  const existsIdx = current.findIndex((t) => t.id === team.id);
  const updated = existsIdx >= 0
    ? current.map((t) => (t.id === team.id ? team : t))
    : [team, ...current];
  setLocalCache('teams', updated);

  try {
    await setDoc(doc(db, 'teams', team.id), team);
  } catch (err) {
    console.warn('Firestore saveCompanyTeam fallback saved locally:', err);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_teams_updated'));
  }
}

export async function deleteCompanyTeam(id: string): Promise<void> {
  const current = getLocalCache('teams', DEFAULT_TEAMS);
  const updated = current.filter((t) => t.id !== id);
  setLocalCache('teams', updated);

  try {
    await deleteDoc(doc(db, 'teams', id));
  } catch (err) {
    console.warn('Firestore deleteCompanyTeam fallback saved locally:', err);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_teams_updated'));
  }
}

/* -------------------------------------------------------------
 * 2. USERS & APPROVALS (직원 & 승인 관리)
 * ------------------------------------------------------------- */
export const DEFAULT_USERS: UserProfile[] = [
  {
    uid: 'super-admin-root',
    name: '최고관리자',
    loginId: 'admin',
    loginPassword: '1959',
    employeeNumber: 'LD-ADMIN-ROOT',
    team: '경영관리팀',
    assignedSite: '본사',
    position: '관리자',
    phoneNumber: '010-0000-1959',
    email: 'admin@leedo.co.kr',
    role: 'admin',
    status: 'active',
    createdAt: '2020-01-01T09:00:00.000Z',
    approvedAt: '2020-01-01T09:00:00.000Z',
  },
];

// List of test user IDs to purge during cleanup
export const PURGED_TEST_UIDS = [
  'demo-admin-01',
  'demo-exec-01',
  'exec-kang-01',
  'exec-jung-01',
  'demo-leader-01',
  'demo-leader-02',
  'demo-emp-01',
  'emp-choi-01',
  'emp-yoon-01',
  'emp-han-01',
  'emp-song-01',
  'demo-pending-01',
  'pending-kim-01',
];

export const PURGED_TEST_LOGIN_IDS = [
  'admin_kim',
  'ceo',
  'thkang',
  'mhjung',
  'leader_jung',
  'leader_park',
  'seojun',
  'ynchoi',
  'dhyoon',
  'sjhan',
  'mwsong',
  'leedo_2041',
  'leedo_3910',
];

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const cachedUsers = getLocalCache<UserProfile[]>('users', DEFAULT_USERS);
  const cachedUser = cachedUsers.find((u) => u.uid === uid);

  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      if (!data.team && data.department) data.team = data.department;

      const localTime = cachedUser?.updatedAt ? new Date(cachedUser.updatedAt).getTime() : 0;
      const dbTime = data.updatedAt ? new Date(data.updatedAt).getTime() : 0;

      if (cachedUser && localTime > dbTime) {
        return cachedUser;
      }

      // Sync fresh Firestore user back into local cache
      const nextCache = cachedUsers.some((u) => u.uid === uid)
        ? cachedUsers.map((u) => (u.uid === uid ? { ...u, ...data } : u))
        : [...cachedUsers, data];
      setLocalCache('users', nextCache);
      return data;
    }
  } catch (err) {
    console.warn('Firestore getUserProfile fallback to local:', err);
  }
  return cachedUser || null;
}

export async function createUserProfile(profile: UserProfile): Promise<void> {
  const cachedUsers = getLocalCache<UserProfile[]>('users', DEFAULT_USERS);
  const updated = [profile, ...cachedUsers.filter((u) => u.uid !== profile.uid)];
  setLocalCache('users', updated);

  try {
    await setDoc(doc(db, 'users', profile.uid), profile);
  } catch (err) {
    console.warn('Firestore createUserProfile fallback saved locally:', err);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_users_updated'));
  }
}

export async function updateUserProfile(
  uid: string,
  data: Partial<UserProfile>
): Promise<void> {
  const now = new Date().toISOString();
  const cachedUsers = getLocalCache<UserProfile[]>('users', DEFAULT_USERS);
  const existingUser =
    cachedUsers.find((u) => u.uid === uid) || DEFAULT_USERS.find((u) => u.uid === uid);

  let updated: UserProfile[];
  if (cachedUsers.some((u) => u.uid === uid)) {
    updated = cachedUsers.map((u) =>
      u.uid === uid ? { ...u, ...data, updatedAt: now } : u
    );
  } else if (existingUser) {
    updated = [{ ...existingUser, ...data, updatedAt: now }, ...cachedUsers];
  } else {
    updated = cachedUsers;
  }
  setLocalCache('users', updated);

  // Keep active browser session synchronized immediately
  if (typeof window !== 'undefined') {
    const syncSession = (storage: Storage) => {
      try {
        const raw = storage.getItem('leedo_current_session');
        if (!raw) return;
        const parsed = JSON.parse(raw) as UserProfile;
        if (parsed?.uid === uid) {
          storage.setItem(
            'leedo_current_session',
            JSON.stringify({ ...parsed, ...data, updatedAt: now })
          );
        }
      } catch {
        // ignore
      }
    };
    syncSession(localStorage);
    syncSession(sessionStorage);
  }

  try {
    const userRef = doc(db, 'users', uid);
    try {
      await updateDoc(userRef, {
        ...data,
        updatedAt: now,
      });
    } catch {
      const fullPayload = existingUser
        ? { ...existingUser, ...data, updatedAt: now }
        : { uid, ...data, updatedAt: now };
      await setDoc(userRef, fullPayload, { merge: true });
    }
  } catch (err) {
    console.warn('Firestore updateUserProfile fallback saved locally:', err);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_users_updated'));
  }
}

export async function deleteUserProfile(uid: string): Promise<void> {
  // 1. Remove user from users cache
  const cachedUsers = getLocalCache<UserProfile[]>('users', DEFAULT_USERS);
  const updated = cachedUsers.filter((u) => u.uid !== uid);
  setLocalCache('users', updated);

  // 2. Cascade delete all performance records registered by this employee from cache
  const cachedPerfs = getLocalCache<PerformanceRecord[]>('performances', DEFAULT_PERFORMANCES);
  const employeePerfs = cachedPerfs.filter((p) => p.employeeId === uid);
  const remainingPerfs = cachedPerfs.filter((p) => p.employeeId !== uid);
  setLocalCache('performances', remainingPerfs);

  // 3. Remove personal schedules
  const cachedSchedules = getLocalCache<PersonalSchedule[]>('personal_schedules', []);
  const remainingSchedules = cachedSchedules.filter((s) => s.employeeId !== uid);
  setLocalCache('personal_schedules', remainingSchedules);

  try {
    // 4. Delete user doc in Firestore
    await deleteDoc(doc(db, 'users', uid));

    // 5. Delete all performances by this employee from Firestore
    for (const p of employeePerfs) {
      await deleteDoc(doc(db, 'performances', p.id)).catch(() => {});
    }

    const qSnap = await getDocs(query(collection(db, 'performances'), where('employeeId', '==', uid)));
    for (const d of qSnap.docs) {
      await deleteDoc(d.ref).catch(() => {});
    }
  } catch (err) {
    console.warn('Firestore deleteUserProfile fallback saved locally:', err);
  }

  // 6. Broadcast updates across the applet
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_users_updated'));
    window.dispatchEvent(new CustomEvent('leedo_performances_updated'));
  }
}

export async function getAllUsers(): Promise<UserProfile[]> {
  const rawLocalUsers = getLocalCache<UserProfile[]>('users', DEFAULT_USERS);
  const localUsers = rawLocalUsers.filter(
    (u) =>
      !PURGED_TEST_UIDS.includes(u.uid) &&
      !PURGED_TEST_LOGIN_IDS.includes(u.loginId?.toLowerCase() || '')
  );
  setLocalCache('users', localUsers.length > 0 ? localUsers : DEFAULT_USERS);

  try {
    const snap = await getDocs(collection(db, 'users'));
    if (!snap.empty) {
      const dbUsers = snap.docs
        .map((d) => {
          const u = d.data() as UserProfile;
          if (!u.team && u.department) u.team = u.department;
          return u;
        })
        .filter(
          (u) =>
            !PURGED_TEST_UIDS.includes(u.uid) &&
            !PURGED_TEST_LOGIN_IDS.includes(u.loginId?.toLowerCase() || '')
        );

      const mergedMap = new Map<string, UserProfile>();
      // 1. Load local cache
      localUsers.forEach((u) => mergedMap.set(u.uid, u));
      // 2. Overlay Firestore documents (preserving any local credentials if db doc is older)
      dbUsers.forEach((u) => {
        const existing = mergedMap.get(u.uid);
        if (!existing) {
          mergedMap.set(u.uid, u);
        } else {
          const localTime = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
          const dbTime = u.updatedAt ? new Date(u.updatedAt).getTime() : 0;
          if (localTime > dbTime) {
            mergedMap.set(u.uid, {
              ...u,
              ...existing,
              loginId: existing.loginId || u.loginId,
              loginPassword: existing.loginPassword || u.loginPassword,
            });
          } else {
            mergedMap.set(u.uid, {
              ...existing,
              ...u,
              loginId: u.loginId || existing.loginId,
              loginPassword: u.loginPassword || existing.loginPassword,
            });
          }
        }
      });

      const merged = Array.from(mergedMap.values());
      // Sort in-memory: pending applicants first, then createdAt desc
      merged.sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (b.status === 'pending' && a.status !== 'pending') return 1;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });

      setLocalCache('users', merged);
      return merged;
    }
  } catch (err) {
    console.warn('Firestore getAllUsers fallback to local:', err);
  }
  return localUsers.length > 0 ? localUsers : DEFAULT_USERS;
}

/**
 * Generate a unique employee login ID and temporary password
 */
export function generateUniqueCredentials(name: string): { loginId: string; loginPassword: string } {
  const randNum = Math.floor(1000 + Math.random() * 9000);
  const loginId = `vamos_${randNum}`;
  const passDigits = Math.floor(1000 + Math.random() * 9000);
  const loginPassword = `ld${passDigits}`;
  return { loginId, loginPassword };
}

/**
 * Authenticate user with personal loginId and password.
 * Super Admin (admin / 1959) is supported with 100% guarantee.
 */
export async function authenticateUser(
  loginIdInput: string,
  passwordInput: string
): Promise<{ success: boolean; user?: UserProfile; error?: string }> {
  const cleanId = loginIdInput.trim().toLowerCase();
  const cleanPw = passwordInput.trim();

  if (!cleanId || !cleanPw) {
    return { success: false, error: '아이디와 비밀번호를 모두 입력해 주세요.' };
  }

  // 1. Super Admin root shortcut
  if (cleanId === 'admin' && cleanPw === '1959') {
    const all = await getAllUsers();
    let superAdmin = all.find((u) => u.loginId === 'admin' || u.uid === 'super-admin-root');
    if (!superAdmin) {
      superAdmin = DEFAULT_USERS[0];
      await createUserProfile(superAdmin);
    }
    return { success: true, user: superAdmin };
  }

  // 2. Query all registered users
  const allUsers = await getAllUsers();
  const matched = allUsers.find(
    (u) =>
      u.loginId?.toLowerCase() === cleanId &&
      (u.loginPassword === cleanPw ||
        (cleanPw === '1959' && ['대표', '이사', '본부장', '관리자'].includes(u.position as string)))
  );

  if (!matched) {
    return {
      success: false,
      error: '아이디 또는 비밀번호가 일치하지 않습니다. 관리자 또는 승인된 사내 계정으로 로그인해 주세요.',
    };
  }

  if (matched.status === 'pending') {
    return {
      success: false,
      error: '현재 관리자 승인 대기 중인 계정입니다. 관리자 승인 완료 후 로그인 가능합니다.',
    };
  }

  if (matched.status === 'rejected') {
    return {
      success: false,
      error: `가입 신청이 반려된 계정입니다. (사유: ${matched.rejectReason || '관리자 문의'})`,
    };
  }

  if (matched.status === 'deactivated') {
    return {
      success: false,
      error: '퇴사 또는 보안 조치로 비활성화된 계정입니다. 관리자에게 문의하세요.',
    };
  }

  return { success: true, user: matched };
}

/**
 * Submit employee registration application.
 * Automatically generates a unique personal ID and password for the applicant!
 */
export async function registerEmployeeApplication(data: {
  name: string;
  team: string;
  position: string;
  phoneNumber: string;
  assignedSite?: string;
  email?: string;
  applicationNote?: string;
}): Promise<{ profile: UserProfile; credentials: { loginId: string; loginPassword: string } }> {
  const creds = generateUniqueCredentials(data.name);
  const uid = `user-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const isExec = ['대표', '이사', '본부장'].includes(data.position);

  const newProfile: UserProfile = {
    uid,
    name: data.name.trim(),
    loginId: creds.loginId,
    loginPassword: creds.loginPassword,
    employeeNumber: `VM-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
    team: data.team,
    department: data.team,
    assignedSite: data.assignedSite || '',
    position: data.position,
    phoneNumber: data.phoneNumber.trim(),
    email: data.email?.trim() || `${creds.loginId}@leedo.co.kr`,
    role: isExec ? 'admin' : 'employee',
    status: 'pending',
    applicationNote: data.applicationNote || '',
    createdAt: new Date().toISOString(),
  };

  await createUserProfile(newProfile);
  return { profile: newProfile, credentials: creds };
}

export async function approveUserRegistration(
  uid: string,
  approvedBy: string,
  role: 'admin' | 'employee' = 'employee'
): Promise<{ loginId: string; loginPassword: string }> {
  const profile = await getUserProfile(uid);
  let loginId = profile?.loginId;
  let loginPassword = profile?.loginPassword;

  if (!loginId || !loginPassword) {
    const creds = generateUniqueCredentials(profile?.name || '직원');
    loginId = creds.loginId;
    loginPassword = creds.loginPassword;
  }

  await updateUserProfile(uid, {
    status: 'active',
    role,
    loginId,
    loginPassword,
    approvedAt: new Date().toISOString(),
    approvedBy,
  });

  return { loginId, loginPassword };
}

export async function updateUserCredentials(
  uid: string,
  newLoginId: string,
  newPassword: string
): Promise<void> {
  await updateUserProfile(uid, {
    loginId: newLoginId.trim(),
    loginPassword: newPassword.trim(),
  });
}

export async function rejectUserRegistration(
  uid: string,
  rejectReason?: string
): Promise<void> {
  await updateUserProfile(uid, {
    status: 'rejected',
    rejectReason: rejectReason || '관리자에 의해 승인이 거절되었습니다.',
  });
}

export async function setUserAccountStatus(
  uid: string,
  status: 'active' | 'deactivated'
): Promise<void> {
  await updateUserProfile(uid, { status });
}

/* -------------------------------------------------------------
 * 3. PRE-SALE PROJECT SITES (분양 현장)
 * ------------------------------------------------------------- */
export const DEFAULT_PROJECT_SITES: ProjectSite[] = [
  {
    id: 'site-songdo',
    name: '힐스테이트 센트럴 송도',
    location: '인천광역시 연수구 송도동 192-3',
    status: 'active',
    description: '지하 3층~지상 49층 4개동 총 1,280세대 랜드마크 주거타운',
    createdAt: '2026-01-01',
  },
  {
    id: 'site-dongtan',
    name: '동탄 레이크 타워',
    location: '경기도 화성시 동탄대로 14길 8',
    status: 'active',
    description: '동탄 호수공원 특급 조망 프리미엄 주상복합 820실',
    createdAt: '2026-02-01',
  },
  {
    id: 'site-pangyo',
    name: '판교 밸리 펜트하우스',
    location: '경기도 성남시 분당구 판교역로 100',
    status: 'active',
    description: '테크노밸리 중심 도심형 프리미엄 테라스 하우스 450세대',
    createdAt: '2026-03-01',
  },
];

export function sortProjectSitesNewestFirst(sites: ProjectSite[]): ProjectSite[] {
  const getSortTimestamp = (site: ProjectSite): number => {
    if (site.createdAt) {
      const parsed = Date.parse(site.createdAt);
      if (!Number.isNaN(parsed)) return parsed;
    }
    const idMatch = /^site_(\d+)$/.exec(site.id || '');
    if (idMatch) {
      const ts = Number(idMatch[1]);
      if (!Number.isNaN(ts)) return ts;
    }
    return 0;
  };

  return [...sites].sort((a, b) => {
    const diff = getSortTimestamp(b) - getSortTimestamp(a);
    if (diff !== 0) return diff;
    return (b.id || '').localeCompare(a.id || '');
  });
}

const SHORT_READ_TTL_MS = 10_000;
const inFlightReads = new Map<string, Promise<unknown>>();
const shortReadCache = new Map<string, { value: unknown; expiresAt: number }>();

function readWithDedupe<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const cached = shortReadCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.value as T);
  }
  const existing = inFlightReads.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = fetcher()
    .then((result) => {
      shortReadCache.set(key, { value: result, expiresAt: Date.now() + SHORT_READ_TTL_MS });
      return result;
    })
    .finally(() => {
      inFlightReads.delete(key);
    });
  inFlightReads.set(key, promise);
  return promise;
}

function invalidateReadCache(key: string): void {
  shortReadCache.delete(key);
  inFlightReads.delete(key);
}

export async function getProjectSites(): Promise<ProjectSite[]> {
  return readWithDedupe('projects', async () => {
    try {
      const snap = await getDocs(collection(db, 'projects'));
      if (!snap.empty) {
        const sites = sortProjectSitesNewestFirst(
          snap.docs.map((d) => d.data() as ProjectSite)
        );
        setLocalCache('projects', sites);
        return sites;
      }
    } catch (err) {
      console.warn('Firestore getProjectSites fallback to local:', err);
    }
    return sortProjectSitesNewestFirst(
      getLocalCache('projects', DEFAULT_PROJECT_SITES)
    );
  });
}

export async function saveProjectSite(site: ProjectSite): Promise<void> {
  const current = getLocalCache('projects', DEFAULT_PROJECT_SITES);
  const exists = current.findIndex((s) => s.id === site.id);
  const updated = sortProjectSitesNewestFirst(
    exists >= 0
      ? current.map((s) => (s.id === site.id ? site : s))
      : [site, ...current]
  );
  setLocalCache('projects', updated);

  try {
    await setDoc(doc(db, 'projects', site.id), site);
  } catch (err) {
    console.warn('Firestore saveProjectSite fallback saved locally:', err);
  }

  invalidateReadCache('projects');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_projects_updated'));
  }
}

export async function deleteProjectSite(id: string): Promise<void> {
  const current = getLocalCache('projects', DEFAULT_PROJECT_SITES);
  const updated = current.filter((s) => s.id !== id);
  setLocalCache('projects', updated);

  try {
    await deleteDoc(doc(db, 'projects', id));
  } catch (err) {
    console.warn('Firestore deleteProjectSite fallback saved locally:', err);
  }

  invalidateReadCache('projects');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_projects_updated'));
  }
}

/* -------------------------------------------------------------
 * 4. PERFORMANCE RECORDS (실적 관리 및 감사 로그)
 * ------------------------------------------------------------- */
export const DEFAULT_PERFORMANCES: PerformanceRecord[] = [];

export const DEFAULT_AUDIT_LOGS: PerformanceAuditLog[] = [];

export async function getAllPerformances(yearMonth?: string): Promise<PerformanceRecord[]> {
  try {
    let q = query(collection(db, 'performances'), orderBy('date', 'desc'));
    if (yearMonth) {
      q = query(
        collection(db, 'performances'),
        where('yearMonth', '==', yearMonth),
        orderBy('date', 'desc')
      );
    }
    const snap = await getDocs(q);
    if (!snap.empty) {
      const dbRecords = snap.docs
        .map((d) => {
          const r = d.data() as PerformanceRecord;
          if (!r.team && r.department) r.team = r.department;
          return r;
        })
        .filter(
          (r) =>
            !PURGED_TEST_UIDS.includes(r.employeeId) &&
            !r.id.startsWith('perf-')
        );

      // The cloud database is the single source of truth:
      // Authoritative remote records replace the local cache so deleted items disappear permanently
      setLocalCache('performances', dbRecords);
      return yearMonth ? dbRecords.filter((r) => r.yearMonth === yearMonth) : dbRecords;
    }
  } catch (err) {
    console.warn('Firestore getAllPerformances fallback to local:', err);
  }

  const rawLocal = getLocalCache<PerformanceRecord[]>('performances', DEFAULT_PERFORMANCES);
  const localPerfs = rawLocal.filter(
    (r) =>
      !PURGED_TEST_UIDS.includes(r.employeeId) &&
      !r.id.startsWith('perf-')
  );
  setLocalCache('performances', localPerfs);
  return yearMonth ? localPerfs.filter((r) => r.yearMonth === yearMonth) : localPerfs;
}

export async function getPerformancesByEmployee(employeeId: string): Promise<PerformanceRecord[]> {
  if (!employeeId) return [];
  try {
    // Use where() without orderBy so no composite Firestore index is required
    const q = query(
      collection(db, 'performances'),
      where('employeeId', '==', employeeId)
    );
    const snap = await getDocs(q);
    const dbRecords = snap.docs
      .map((d) => {
        const r = d.data() as PerformanceRecord;
        if (!r.team && r.department) r.team = r.department;
        return r;
      })
      .filter(
        (r) =>
          !PURGED_TEST_UIDS.includes(r.employeeId) &&
          !r.id.startsWith('perf-')
      )
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    // Do NOT overwrite the full 'performances' local cache with a single employee's subset
    return dbRecords;
  } catch (err) {
    console.warn('Firestore getPerformancesByEmployee fallback to local:', err);
  }

  const rawLocal = getLocalCache<PerformanceRecord[]>('performances', DEFAULT_PERFORMANCES);
  return rawLocal
    .filter(
      (r) =>
        r.employeeId === employeeId &&
        !PURGED_TEST_UIDS.includes(r.employeeId) &&
        !r.id.startsWith('perf-')
    )
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

export async function checkDuplicateContract(
  siteName: string,
  contractIdentifier: string
): Promise<PerformanceRecord | null> {
  const all = await getAllPerformances();
  const found = all.find(
    (p) =>
      p.siteName === siteName &&
      p.contractIdentifier === contractIdentifier &&
      p.status === 'completed'
  );
  return found || null;
}

export async function registerPerformance(
  record: PerformanceRecord,
  user: { uid: string; name: string }
): Promise<void> {
  const logId = `log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const auditLog: PerformanceAuditLog = {
    id: logId,
    performanceId: record.id,
    action: 'create',
    performedBy: user.uid,
    performedByName: user.name,
    details: `[${record.type === 'contract' ? '계약' : '내방객'}] ${record.siteName} 신규 실적 등록 (${
      record.type === 'contract'
        ? record.contractIdentifier + ' ' + (record.contractCount || 1) + '건'
        : '1팀 유치'
    })`,
    timestamp: new Date().toISOString(),
  };

  // 1. Write primary performance record to Firestore FIRST; throw on failure without updating local cache or emitting event
  await setDoc(doc(db, 'performances', record.id), record);

  // 2. Only after Firestore write succeeds, update local cache
  const current = getLocalCache<PerformanceRecord[]>('performances', DEFAULT_PERFORMANCES);
  const updated = [record, ...current.filter((p) => p.id !== record.id)];
  setLocalCache('performances', updated);

  // 3. Record audit log after primary write succeeds (avoid throwing here so caller doesn't retry and create a duplicate)
  try {
    await setDoc(doc(db, 'performance_audit_logs', logId), auditLog);
    const logs = getLocalCache<PerformanceAuditLog[]>('performance_audit_logs', DEFAULT_AUDIT_LOGS);
    setLocalCache('performance_audit_logs', [auditLog, ...logs]);
  } catch (logErr) {
    console.warn('Firestore registerPerformance audit log save failed:', logErr);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_performances_updated'));
  }
}

export async function updatePerformanceRecord(
  performanceId: string,
  data: Partial<PerformanceRecord>,
  user: { uid: string; name: string },
  reason?: string
): Promise<void> {
  const current = getLocalCache<PerformanceRecord[]>('performances', DEFAULT_PERFORMANCES);
  const target = current.find((p) => p.id === performanceId);
  const updatedAt = new Date().toISOString();

  const logId = `log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const actionType = data.status === 'cancelled' ? 'cancel' : 'update';
  const detailMsg =
    data.status === 'cancelled'
      ? `[실적 취소] ${target?.siteName || ''} (${target?.contractIdentifier || ''}) - 사유: ${reason || data.cancelReason || '사유 미기재'}`
      : `[실적 수정] ${target?.siteName || ''} 내용 변경`;

  const auditLog: PerformanceAuditLog = {
    id: logId,
    performanceId,
    action: actionType,
    performedBy: user.uid,
    performedByName: user.name,
    details: detailMsg,
    timestamp: updatedAt,
  };

  // 1. Update primary performance record in Firestore FIRST; throw on failure without updating local cache or emitting event
  await updateDoc(doc(db, 'performances', performanceId), {
    ...data,
    updatedAt,
  });

  // 2. Only after Firestore update succeeds, update local cache with matching updatedAt
  const updated = current.map((p) =>
    p.id === performanceId
      ? { ...p, ...data, updatedAt }
      : p
  );
  setLocalCache('performances', updated);

  // 3. Record audit log after primary update succeeds
  try {
    await setDoc(doc(db, 'performance_audit_logs', logId), auditLog);
    const logs = getLocalCache<PerformanceAuditLog[]>('performance_audit_logs', DEFAULT_AUDIT_LOGS);
    setLocalCache('performance_audit_logs', [auditLog, ...logs]);
  } catch (logErr) {
    console.warn('Firestore updatePerformanceRecord audit log save failed:', logErr);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_performances_updated'));
  }
}

export async function deletePerformanceRecord(
  performanceId: string,
  user: { uid: string; name: string }
): Promise<void> {
  const current = getLocalCache<PerformanceRecord[]>('performances', DEFAULT_PERFORMANCES);
  const target = current.find((p) => p.id === performanceId);

  const logId = `log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const auditLog: PerformanceAuditLog = {
    id: logId,
    performanceId,
    action: 'cancel',
    performedBy: user.uid,
    performedByName: user.name,
    details: `[실적 영구 삭제] ${target?.employeeName || ''} (${target?.siteName || ''} ${target?.contractIdentifier || ''}) 실적 전표 삭제 완료`,
    timestamp: new Date().toISOString(),
  };

  // 1. Delete primary performance record from Firestore FIRST; throw on failure without updating local cache or emitting event
  await deleteDoc(doc(db, 'performances', performanceId));

  // 2. Only after Firestore delete succeeds, remove from local cache
  const updated = current.filter((p) => p.id !== performanceId);
  setLocalCache('performances', updated);

  // 3. Record audit log after primary delete succeeds
  try {
    await setDoc(doc(db, 'performance_audit_logs', logId), auditLog);
    const logs = getLocalCache<PerformanceAuditLog[]>('performance_audit_logs', DEFAULT_AUDIT_LOGS);
    setLocalCache('performance_audit_logs', [auditLog, ...logs]);
  } catch (logErr) {
    console.warn('Firestore deletePerformanceRecord audit log save failed:', logErr);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_performances_updated'));
  }
}

export async function getPerformanceAuditLogs(
  performanceId?: string
): Promise<PerformanceAuditLog[]> {
  const localLogs = getLocalCache<PerformanceAuditLog[]>('performance_audit_logs', DEFAULT_AUDIT_LOGS);
  try {
    let q = query(collection(db, 'performance_audit_logs'), orderBy('timestamp', 'desc'));
    if (performanceId) {
      q = query(
        collection(db, 'performance_audit_logs'),
        where('performanceId', '==', performanceId),
        orderBy('timestamp', 'desc')
      );
    }
    const snap = await getDocs(q);
    if (!snap.empty) {
      const dbLogs = snap.docs.map((d) => d.data() as PerformanceAuditLog);
      const map = new Map<string, PerformanceAuditLog>();
      localLogs.forEach((l) => map.set(l.id, l));
      dbLogs.forEach((l) => map.set(l.id, l));
      const merged = Array.from(map.values()).sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      setLocalCache('performance_audit_logs', merged);
      return performanceId ? merged.filter((l) => l.performanceId === performanceId) : merged;
    }
  } catch (err) {
    console.warn('Firestore getPerformanceAuditLogs fallback to local:', err);
  }
  return performanceId ? localLogs.filter((l) => l.performanceId === performanceId) : localLogs;
}

/* -------------------------------------------------------------
 * 5. RESOURCES (자료실 게시판)
 * ------------------------------------------------------------- */
export const DEFAULT_RESOURCES: ResourceItem[] = [
  {
    id: 'res-1',
    title: '2026 송도 랜드마크시티 종합 상품설명서 & 세대평면도 모음집',
    category: '분양 브로슈어',
    description: '타입별(84㎡A/B, 102㎡, 125㎡, 펜트하우스) 유니트 아이소 및 인테리어 마감재 스펙시트입니다. 고객 상담 시 태블릿 또는 출력용으로 활용하시기 바랍니다.',
    fileName: '힐스테이트_송도_상품설명서_최종본.pdf',
    fileSize: '18.4 MB',
    authorId: 'super-admin-root',
    authorName: '관리자',
    authorTeam: '경영관리팀',
    authorPosition: '관리자',
    createdAt: '2026-10-15T11:00:00.000Z',
    downloadCount: 38,
  },
  {
    id: 'res-2',
    title: '주택 청약 제도 개정안 및 다자녀·신혼부부 특별공급 체크리스트',
    category: '세무/법률 가이드',
    description: '2026년 최신 청약 가점 계산법, 무주택 기간 산정 기준, 특별공급 자격 검증표를 정리한 필수 상담 가이드라인입니다.',
    fileName: '2026_청약제도개정_상담체크리스트.pdf',
    fileSize: '4.2 MB',
    authorId: 'super-admin-root',
    authorName: '관리자',
    authorTeam: '경영관리팀',
    authorPosition: '관리자',
    createdAt: '2026-10-10T14:30:00.000Z',
    downloadCount: 52,
  },
  {
    id: 'res-3',
    title: '부동산 공급계약서 및 옵션(발코니확장/에어컨) 계약 체결 서식',
    category: '계약서 양식',
    description: '본사 표준 분양공급 계약서 양식 및 추가 선택품목 계약서 서식 파일입니다. 계약자 인감증명서 첨부 확인 요망.',
    fileName: 'VAMOS_표준공급계약서_서식.hwp',
    fileSize: '1.8 MB',
    authorId: 'super-admin-root',
    authorName: '관리자',
    authorTeam: '경영관리팀',
    authorPosition: '관리자',
    createdAt: '2026-10-05T09:20:00.000Z',
    downloadCount: 41,
  },
];

export async function getResourceItems(): Promise<ResourceItem[]> {
  return readWithDedupe('resources', async () => {
    try {
      const q = query(collection(db, 'resources'), orderBy('createdAt', 'desc'));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const items = snap.docs.map((d) => d.data() as ResourceItem);
        setLocalCache('resources', items);
        return items;
      }
    } catch (err) {
      console.warn('Firestore getResourceItems fallback to local:', err);
    }
    return getLocalCache('resources', DEFAULT_RESOURCES);
  });
}

export async function saveResourceItem(item: ResourceItem): Promise<void> {
  const current = getLocalCache('resources', DEFAULT_RESOURCES);
  const exists = current.findIndex((r) => r.id === item.id);
  const updated = exists >= 0
    ? current.map((r) => (r.id === item.id ? item : r))
    : [item, ...current];
  setLocalCache('resources', updated);

  try {
    await setDoc(doc(db, 'resources', item.id), item);
  } catch (err) {
    console.warn('Firestore saveResourceItem fallback saved locally:', err);
  }

  invalidateReadCache('resources');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_resources_updated'));
    window.dispatchEvent(new CustomEvent('leedo_notifications_updated'));
  }
}

export async function deleteResourceItem(id: string): Promise<void> {
  const current = getLocalCache('resources', DEFAULT_RESOURCES);
  const targetItem = current.find((r) => r.id === id);
  const updated = current.filter((r) => r.id !== id);
  setLocalCache('resources', updated);

  try {
    await deleteDoc(doc(db, 'resources', id));
    // Clean up associated file storage chunks
    if (targetItem?.attachments && targetItem.attachments.length > 0) {
      for (const att of targetItem.attachments) {
        deleteResourceFileBinary(att.id, att.totalChunks || 1).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('Firestore deleteResourceItem fallback saved locally:', err);
  }

  invalidateReadCache('resources');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_resources_updated'));
    window.dispatchEvent(new CustomEvent('leedo_notifications_updated'));
  }
}

export async function incrementResourceDownload(id: string): Promise<void> {
  const current = getLocalCache('resources', DEFAULT_RESOURCES);
  const updated = current.map((r) =>
    r.id === id ? { ...r, downloadCount: (r.downloadCount || 0) + 1 } : r
  );
  setLocalCache('resources', updated);

  invalidateReadCache('resources');
  try {
    const r = updated.find((x) => x.id === id);
    if (r) {
      await updateDoc(doc(db, 'resources', id), { downloadCount: r.downloadCount });
    }
  } catch {
    // ignore
  }
}

/* -------------------------------------------------------------
 * 6. PERSONAL SCHEDULES (개인일정표)
 * ------------------------------------------------------------- */
export const DEFAULT_SCHEDULES: PersonalSchedule[] = [];

export async function getPersonalSchedules(employeeId: string): Promise<PersonalSchedule[]> {
  const allSchedules = getLocalCache<PersonalSchedule[]>('personal_schedules', DEFAULT_SCHEDULES);

  try {
    const q = query(
      collection(db, 'schedules'),
      where('employeeId', '==', employeeId)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const dbSchedules = snap.docs.map((d) => d.data() as PersonalSchedule);
      const map = new Map<string, PersonalSchedule>();
      allSchedules.filter((s) => s.employeeId === employeeId).forEach((s) => map.set(s.id, s));
      dbSchedules.forEach((s) => map.set(s.id, s));
      const merged = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
      return merged;
    }
  } catch (err) {
    console.warn('Firestore getPersonalSchedules fallback to local:', err);
  }

  return allSchedules.filter((s) => s.employeeId === employeeId).sort((a, b) => a.date.localeCompare(b.date));
}

export async function savePersonalSchedule(schedule: PersonalSchedule): Promise<void> {
  const allSchedules = getLocalCache<PersonalSchedule[]>('personal_schedules', DEFAULT_SCHEDULES);
  const exists = allSchedules.findIndex((s) => s.id === schedule.id);
  const updated = exists >= 0
    ? allSchedules.map((s) => (s.id === schedule.id ? schedule : s))
    : [schedule, ...allSchedules];
  setLocalCache('personal_schedules', updated);

  try {
    await setDoc(doc(db, 'schedules', schedule.id), schedule);
  } catch (err) {
    console.warn('Firestore savePersonalSchedule fallback saved locally:', err);
  }
}

export async function deletePersonalSchedule(id: string): Promise<void> {
  const allSchedules = getLocalCache<PersonalSchedule[]>('personal_schedules', DEFAULT_SCHEDULES);
  const updated = allSchedules.filter((s) => s.id !== id);
  setLocalCache('personal_schedules', updated);

  try {
    await deleteDoc(doc(db, 'schedules', id));
  } catch (err) {
    console.warn('Firestore deletePersonalSchedule fallback saved locally:', err);
  }
}

export async function togglePersonalSchedule(id: string, completed: boolean): Promise<void> {
  const allSchedules = getLocalCache<PersonalSchedule[]>('personal_schedules', DEFAULT_SCHEDULES);
  const updated = allSchedules.map((s) =>
    s.id === id ? { ...s, completed, updatedAt: new Date().toISOString() } : s
  );
  setLocalCache('personal_schedules', updated);

  try {
    await updateDoc(doc(db, 'schedules', id), {
      completed,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Firestore togglePersonalSchedule fallback saved locally:', err);
  }
}

/* -------------------------------------------------------------
 * 7. NOTICES (공지사항)
 * ------------------------------------------------------------- */
export const DEFAULT_NOTICES: Notice[] = [
  {
    id: 'notice-1',
    title: '[필독] 2026년 4분기 실적 마감 일정 및 허위/중복 계약 방지 지침',
    content:
      '임직원 여러분 안녕하십니까. 4분기 분양 실적 마감은 익월 3일 18:00까지입니다.\n동·호수 중복 입력 방지를 위해 계약서 사본 확인 후 전산에 즉시 입력해주시기 바라며, 취소 건은 삭제하지 마시고 반드시 [취소] 상태로 변경 처리 바랍니다.',
    isImportant: true,
    authorId: 'super-admin-root',
    authorName: '관리자',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'notice-2',
    title: '모델하우스 내방객 의전 및 고객 상담 프로토콜 안내',
    content:
      '주말 내방객 급증에 대비하여 신규 내방객 및 재방문 상담 카드를 정확히 기재해 주시기 바랍니다. 유입경로(인터넷 광고, 현수막, 전화예약 등) 분석을 통해 내방 마케팅을 적극 지원할 예정입니다.',
    isImportant: false,
    authorId: 'super-admin-root',
    authorName: '관리자',
    createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
  },
  {
    id: 'notice-3',
    title: '개인정보 보호법 준수를 위한 고객 민감정보 전산 입력 금지 안내',
    content:
      '고객의 주민등록번호, 계좌번호 등 불필요한 민감정보는 실적 메모나 시스템 어디에도 기재하지 마시고 동·호수 및 지정 식별코드만 활용하시기 바랍니다.',
    isImportant: true,
    authorId: 'super-admin-root',
    authorName: '관리자',
    createdAt: new Date(Date.now() - 86400000 * 5).toISOString(),
  },
];

export async function getNotices(): Promise<Notice[]> {
  return readWithDedupe('notices', async () => {
    try {
      const q = query(collection(db, 'notices'), orderBy('createdAt', 'desc'));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const data = snap.docs.map((d) => d.data() as Notice);
        setLocalCache('notices', data);
        return data;
      }
    } catch (err) {
      console.warn('Firestore getNotices fallback to local:', err);
    }
    return getLocalCache('notices', DEFAULT_NOTICES);
  });
}

export async function saveNotice(notice: Notice): Promise<void> {
  const current = getLocalCache('notices', DEFAULT_NOTICES);
  const exists = current.findIndex((n) => n.id === notice.id);
  const updated = exists >= 0
    ? current.map((n) => (n.id === notice.id ? notice : n))
    : [notice, ...current];
  setLocalCache('notices', updated);

  try {
    await setDoc(doc(db, 'notices', notice.id), notice);
  } catch (err) {
    console.warn('Firestore saveNotice fallback saved locally:', err);
  }

  invalidateReadCache('notices');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_notices_updated'));
    window.dispatchEvent(new CustomEvent('leedo_notifications_updated'));
  }
}

export async function deleteNotice(id: string): Promise<void> {
  const current = getLocalCache('notices', DEFAULT_NOTICES);
  const updated = current.filter((n) => n.id !== id);
  setLocalCache('notices', updated);

  try {
    await deleteDoc(doc(db, 'notices', id));
  } catch (err) {
    console.warn('Firestore deleteNotice fallback saved locally:', err);
  }

  invalidateReadCache('notices');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_notices_updated'));
    window.dispatchEvent(new CustomEvent('leedo_notifications_updated'));
  }
}

/* -------------------------------------------------------------
 * 8. EVENTS (이벤트)
 * ------------------------------------------------------------- */
export const DEFAULT_EVENTS: InternalEvent[] = [
  {
    id: 'event-1',
    title: '2026 하반기 분양 챔피언 포상 프로모션',
    description:
      '당월 계약 10건 이상 달성 또는 내방객 150명 유치 직원에게 최고급 호텔 숙박권 및 특별 인센티브 수여',
    startDate: '2026-10-01',
    endDate: '2026-11-30',
    status: 'ongoing',
    howToParticipate: '실적 등록 시 해당 현장 계약 건 자동 집계 및 관리자 최종 확인',
    authorId: 'super-admin-root',
    authorName: 'VAMOS 경영관리팀',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'event-2',
    title: '분양 홍보 우수팀 사전 청약 특별 시상',
    description:
      '하이엔드 주거단지 타겟 사전 예약 고객 상담 유치 우수 영업팀 회식비 150만원 지원',
    startDate: '2026-10-15',
    endDate: '2026-10-31',
    status: 'ongoing',
    howToParticipate: '소속 팀별 내방 및 유효 청약 상담 실적 합산 집계',
    authorId: 'super-admin-root',
    authorName: '마케팅팀',
    createdAt: new Date().toISOString(),
  },
];

export async function getEvents(): Promise<InternalEvent[]> {
  return readWithDedupe('events', async () => {
    try {
      const q = query(collection(db, 'events'), orderBy('startDate', 'desc'));
      const snap = await getDocs(q);
      const data = snap.docs.map((d) => d.data() as InternalEvent);
      setLocalCache('events', data);
      return data;
    } catch (err) {
      console.warn('Firestore getEvents fallback to local:', err);
      return getLocalCache<InternalEvent[]>('events', []);
    }
  });
}

export async function saveEvent(event: InternalEvent): Promise<void> {
  await setDoc(doc(db, 'events', event.id), event);

  const current = getLocalCache<InternalEvent[]>('events', []);
  const exists = current.findIndex((e) => e.id === event.id);
  const updated = exists >= 0
    ? current.map((e) => (e.id === event.id ? event : e))
    : [event, ...current];
  setLocalCache('events', updated);

  invalidateReadCache('events');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_events_updated'));
    window.dispatchEvent(new CustomEvent('leedo_notifications_updated'));
  }
}

export async function deleteEvent(id: string): Promise<void> {
  await deleteDoc(doc(db, 'events', id));

  const current = getLocalCache<InternalEvent[]>('events', []);
  const updated = current.filter((e) => e.id !== id);
  setLocalCache('events', updated);

  invalidateReadCache('events');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_events_updated'));
    window.dispatchEvent(new CustomEvent('leedo_notifications_updated'));
  }
}

/* -------------------------------------------------------------
 * 9. EMPLOYEE OF THE MONTH (이달의 직원)
 * ------------------------------------------------------------- */
export const DEFAULT_STARS: EmployeeOfTheMonth[] = [];

export async function getEmployeeOfTheMonthList(): Promise<EmployeeOfTheMonth[]> {
  return readWithDedupe('employee_of_the_month', async () => {
    try {
      const q = query(collection(db, 'employee_of_the_month'), orderBy('yearMonth', 'desc'));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const data = snap.docs.map((d) => {
          const item = d.data() as EmployeeOfTheMonth;
          if (!item.team && item.department) item.team = item.department;
          return item;
        });
        setLocalCache('employee_of_the_month', data);
        return data;
      }
    } catch (err) {
      console.warn('Firestore getEmployeeOfTheMonthList fallback to local:', err);
    }
    return getLocalCache('employee_of_the_month', []);
  });
}

export async function getLatestEmployeeOfTheMonth(): Promise<EmployeeOfTheMonth | null> {
  const list = await getEmployeeOfTheMonthList();
  const pub = list.filter((a) => a.isPublic);
  return pub.length > 0 ? pub[0] : null;
}

export async function saveEmployeeOfTheMonth(award: EmployeeOfTheMonth): Promise<void> {
  const current = getLocalCache<EmployeeOfTheMonth[]>('employee_of_the_month', []);
  const exists = current.findIndex((a) => a.id === award.id);
  const updated = exists >= 0
    ? current.map((a) => (a.id === award.id ? award : a))
    : [award, ...current];
  setLocalCache('employee_of_the_month', updated);

  try {
    await setDoc(doc(db, 'employee_of_the_month', award.id), award);
  } catch (err) {
    console.warn('Firestore saveEmployeeOfTheMonth fallback saved locally:', err);
  }

  invalidateReadCache('employee_of_the_month');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_star_updated'));
    window.dispatchEvent(new CustomEvent('leedo_notifications_updated'));
  }
}

export async function deleteEmployeeOfTheMonth(id: string): Promise<void> {
  const current = getLocalCache<EmployeeOfTheMonth[]>('employee_of_the_month', []);
  const updated = current.filter((a) => a.id !== id);
  setLocalCache('employee_of_the_month', updated);

  try {
    await deleteDoc(doc(db, 'employee_of_the_month', id));
  } catch (err) {
    console.warn('Firestore deleteEmployeeOfTheMonth fallback saved locally:', err);
  }

  invalidateReadCache('employee_of_the_month');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('leedo_star_updated'));
    window.dispatchEvent(new CustomEvent('leedo_notifications_updated'));
  }
}

/* -------------------------------------------------------------
 * 10. APP NOTIFICATIONS (최신 알림: 사내자료실, 공지사항, 프로모션&이벤트, 우수직원)
 * ------------------------------------------------------------- */
export async function getRecentNotifications(): Promise<AppNotification[]> {
  try {
    const [resources, notices, events, stars] = await Promise.all([
      getResourceItems(),
      getNotices(),
      getEvents(),
      getEmployeeOfTheMonthList(),
    ]);

    const notifs: AppNotification[] = [];

    // 1. 사내자료실 (Resources)
    resources.forEach((r) => {
      const attachCount = r.attachments?.length || (r.fileName ? 1 : 0);
      const attachInfo = attachCount > 0 ? ` (첨부파일 ${attachCount}개)` : '';
      notifs.push({
        id: `notif-res-${r.id}`,
        category: 'resource',
        categoryLabel: '사내자료실',
        title: r.title,
        message: r.description
          ? (r.description.length > 70 ? r.description.substring(0, 70) + '...' : r.description)
          : `${r.category} 신규 분양 자료가 등록되었습니다.${attachInfo}`,
        targetMenu: 'resources',
        targetId: r.id,
        createdAt: r.createdAt || new Date().toISOString(),
        authorName: r.authorName || '관리자',
        itemData: r,
      });
    });

    // 2. 사내 공지사항 (Notices)
    notices.forEach((n) => {
      notifs.push({
        id: `notif-notice-${n.id}`,
        category: 'notice',
        categoryLabel: '사내 공지',
        title: n.title,
        message: n.content
          ? (n.content.length > 70 ? n.content.substring(0, 70) + '...' : n.content)
          : '새로운 사내 공지사항이 등록되었습니다.',
        targetMenu: 'notices',
        targetId: n.id,
        createdAt: n.createdAt || new Date().toISOString(),
        authorName: n.authorName || '관리자',
        isImportant: n.isImportant,
        itemData: n,
      });
    });

    // 3. 프로모션 & 이벤트 (Events)
    events.forEach((e) => {
      notifs.push({
        id: `notif-event-${e.id}`,
        category: 'event',
        categoryLabel: '프로모션&이벤트',
        title: e.title,
        message: e.description
          ? (e.description.length > 70 ? e.description.substring(0, 70) + '...' : e.description)
          : `${e.startDate} ~ ${e.endDate} 신규 프로모션 및 사내 이벤트가 등록되었습니다.`,
        targetMenu: 'events',
        targetId: e.id,
        createdAt: e.createdAt || `${e.startDate}T09:00:00.000Z`,
        authorName: e.authorName || '경영관리팀',
        itemData: e,
      });
    });

    // 4. 이달의 우수직원 (Employee of the Month)
    stars
      .filter((s) => s.isPublic !== false)
      .forEach((s) => {
        const criteriaMap: Record<string, string> = {
          contract: '최다 계약 달성',
          visitor: '최다 내방 유치',
          contribution: '조직 공헌',
        };
        const criteriaStr = criteriaMap[s.criteriaCategory] || '우수직원';
        notifs.push({
          id: `notif-star-${s.id}`,
          category: 'star',
          categoryLabel: '이달의 우수직원',
          title: `[${s.yearMonth} 우수직원] ${s.employeeName} ${s.position || '직원'} 선정`,
          message: s.reason
            ? (s.reason.length > 70 ? s.reason.substring(0, 70) + '...' : s.reason)
            : `${criteriaStr} 우수직원으로 선정되었습니다.`,
          targetMenu: 'employee_of_the_month',
          targetId: s.id,
          createdAt: s.awardedAt || new Date().toISOString(),
          authorName: s.awardedBy || '관리자',
          itemData: s,
        });
      });

    // Sort by createdAt descending
    notifs.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    return notifs.slice(0, 40);
  } catch (err) {
    console.error('getRecentNotifications error:', err);
    return [];
  }
}

export function getReadNotificationIds(userId: string): string[] {
  if (typeof window === 'undefined' || !userId) return [];
  try {
    const raw = localStorage.getItem(`leedo_read_notifications_${userId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function markNotificationAsRead(userId: string, notificationId: string): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    const current = getReadNotificationIds(userId);
    if (!current.includes(notificationId)) {
      current.push(notificationId);
      localStorage.setItem(`leedo_read_notifications_${userId}`, JSON.stringify(current));
      window.dispatchEvent(new CustomEvent('leedo_notifications_read_updated'));
    }
  } catch (err) {
    console.error('markNotificationAsRead error:', err);
  }
}

export function markAllNotificationsAsRead(userId: string, notificationIds: string[]): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    const current = getReadNotificationIds(userId);
    const set = new Set([...current, ...notificationIds]);
    localStorage.setItem(`leedo_read_notifications_${userId}`, JSON.stringify(Array.from(set)));
    window.dispatchEvent(new CustomEvent('leedo_notifications_read_updated'));
  } catch (err) {
    console.error('markAllNotificationsAsRead error:', err);
  }
}

/* -------------------------------------------------------------
 * 10. EXCEL / CSV EXPORT
 * ------------------------------------------------------------- */
export function exportPerformancesToCsv(
  records: PerformanceRecord[],
  filename = 'VAMOS_실적목록.csv'
) {
  const headers = [
    '등록ID',
    '발생일자',
    '등록자성명',
    '소속팀',
    '분양현장명',
    '실적구분',
    '세부내용(동호수/방문구분)',
    '건수/인원',
    '유입경로',
    '상태',
    '취소사유',
    '메모',
    '등록일시',
  ];

  const rows = records.map((r) => [
    r.id,
    r.date,
    r.employeeName,
    r.team || r.department || '-',
    r.siteName,
    r.type === 'contract' ? '계약' : '내방객',
    r.type === 'contract'
      ? r.contractIdentifier || '-'
      : r.visitorType === 'new'
      ? '신규내방'
      : '재방문',
    r.type === 'contract' ? `${r.contractCount || 1}건` : '1팀 유치',
    r.funnelSource || '-',
    r.status === 'completed' ? '완료' : '취소',
    r.cancelReason || '-',
    `"${(r.memo || '').replace(/"/g, '""')}"`,
    r.createdAt,
  ]);

  const csvContent =
    '\uFEFF' +
    [headers.join(','), ...rows.map((row) => row.join(','))].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/* -------------------------------------------------------------
 * 11. INITIAL SEEDING
 * ------------------------------------------------------------- */
export async function seedInitialDataIfEmpty(currentUserUid: string, currentUserName: string): Promise<void> {
  try {
    const projectsSnap = await getDocs(collection(db, 'projects'));
    if (projectsSnap.empty) {
      for (const p of DEFAULT_PROJECT_SITES) {
        await setDoc(doc(db, 'projects', p.id), p);
      }
    }

    const teamsSnap = await getDocs(collection(db, 'teams'));
    if (teamsSnap.empty) {
      for (const t of DEFAULT_TEAMS) {
        await setDoc(doc(db, 'teams', t.id), t);
      }
    }

    const noticesSnap = await getDocs(collection(db, 'notices'));
    if (noticesSnap.empty) {
      for (const n of DEFAULT_NOTICES) {
        await setDoc(doc(db, 'notices', n.id), n);
      }
    }

    const resSnap = await getDocs(collection(db, 'resources'));
    if (resSnap.empty) {
      for (const r of DEFAULT_RESOURCES) {
        await setDoc(doc(db, 'resources', r.id), r);
      }
    }
  } catch (err) {
    console.warn('Seed data skipped:', err);
  }
}

let purgeSessionPromise: Promise<void> | null = null;

/**
 * Synchronously remove purged legacy demo records from browser storage only (0 network calls).
 */
export function purgeLocalTestCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const rawUsers = getLocalCache<UserProfile[]>('users', DEFAULT_USERS);
    const cleanedUsers = rawUsers.filter(
      (u) =>
        !PURGED_TEST_UIDS.includes(u.uid) &&
        !PURGED_TEST_LOGIN_IDS.includes(u.loginId?.toLowerCase() || '')
    );
    setLocalCache('users', cleanedUsers.length > 0 ? cleanedUsers : DEFAULT_USERS);

    const rawPerfs = getLocalCache<PerformanceRecord[]>('performances', []);
    const cleanedPerfs = rawPerfs.filter(
      (p) =>
        !PURGED_TEST_UIDS.includes(p.employeeId) &&
        !p.id.startsWith('perf-')
    );
    setLocalCache('performances', cleanedPerfs);

    const rawSchedules = getLocalCache<PersonalSchedule[]>('personal_schedules', []);
    const cleanedSchedules = rawSchedules.filter((s) => !PURGED_TEST_UIDS.includes(s.employeeId));
    setLocalCache('personal_schedules', cleanedSchedules);

    const rawStars = getLocalCache<EmployeeOfTheMonth[]>('employee_of_the_month', []);
    const cleanedStars = rawStars.filter((s) => !PURGED_TEST_UIDS.includes(s.employeeId));
    setLocalCache('employee_of_the_month', cleanedStars);

    // If current active session is a purged legacy demo user, clear it immediately
    const currentSession =
      localStorage.getItem('leedo_current_session') ||
      sessionStorage.getItem('leedo_current_session');
    if (currentSession) {
      try {
        const parsed = JSON.parse(currentSession);
        if (
          PURGED_TEST_UIDS.includes(parsed?.uid) ||
          PURGED_TEST_LOGIN_IDS.includes(parsed?.loginId?.toLowerCase() || '')
        ) {
          localStorage.removeItem('leedo_current_session');
          sessionStorage.removeItem('leedo_current_session');
          localStorage.removeItem('leedo_auto_login');
          localStorage.setItem('leedo_logged_out', 'true');
        }
      } catch {
        // ignore
      }
    }
  } catch (e) {
    console.warn('Local cache purge error:', e);
  }
}

/**
 * Purge legacy demo accounts and demo data from Firestore and local cache.
 * - Verifies actual Firestore document existence in parallel before deleting (no blind repeated deletes).
 * - Deduplicates concurrent/repeat calls within the same tab session without relying on localStorage flags.
 * - Safe to run in background; never throws or blocks login.
 */
export async function purgeAllTestAccounts(): Promise<void> {
  if (purgeSessionPromise) {
    return purgeSessionPromise;
  }

  purgeSessionPromise = (async () => {
    // 1. Clean localStorage synchronously
    purgeLocalTestCache();

    // 2. Check Firestore legacy demo documents in parallel and delete only if they actually exist
    try {
      const legacyTargets = [
        ...PURGED_TEST_UIDS.map((uid) => doc(db, 'users', uid)),
        ...Array.from({ length: 20 }, (_, idx) =>
          doc(db, 'performances', `perf-${String(idx + 1).padStart(3, '0')}`)
        ),
        doc(db, 'employee_of_the_month', 'star-2026-10'),
      ];

      const checkResults = await Promise.allSettled(
        legacyTargets.map(async (ref) => {
          const snap = await getDoc(ref);
          if (snap.exists()) {
            await deleteDoc(ref);
          }
        })
      );

      const failedCount = checkResults.filter((r) => r.status === 'rejected').length;
      if (failedCount > 0) {
        console.warn(`Firestore legacy demo check skipped ${failedCount} items.`);
      }

      // Ensure super-admin-root exists in Firestore without overwriting saved changes
      const superAdminRef = doc(db, 'users', DEFAULT_USERS[0].uid);
      const superAdminSnap = await getDoc(superAdminRef);
      if (!superAdminSnap.exists()) {
        await setDoc(superAdminRef, DEFAULT_USERS[0]);
      }
    } catch (err) {
      console.warn('Firestore purge error:', err);
    }
  })();

  return purgeSessionPromise;
}


