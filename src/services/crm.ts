import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  query,
  where,
  runTransaction,
  arrayUnion,
  deleteField,
  type FieldValue,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import type {
  CompanyTeam,
  Customer,
  CustomerAuditLog,
  CustomerSiteVisit,
  CustomerVisit,
  PerformanceAuditLog,
  PerformanceRecord,
  ProjectSite,
  UserProfile,
} from '../types';

export type CrmViewerScope = 'all' | 'team' | 'own';

/**
 * Minimal employee profile projection used by CRM assignee selectors.
 * Intentionally excludes loginPassword and never writes to localStorage.
 */
export interface CrmEmployeeOption {
  uid: string;
  name: string;
  employeeNumber?: string;
  loginId?: string;
  team: string;
  department?: string;
  position: string;
  status: UserProfile['status'];
  role: UserProfile['role'];
}

export type CrmAutoVisitorCheckResult =
  | { status: 'ok'; count: number }
  | { status: 'error'; message: string };

export interface CrmCollectionMap {
  customers: string;
  visits: string;
  siteVisits: string;
  auditLogs: string;
  performances: string;
  performanceAuditLogs: string;
}

const PROD_COLLECTIONS: Readonly<CrmCollectionMap> = Object.freeze({
  customers: 'customers',
  visits: 'customer_visits',
  siteVisits: 'customer_site_visits',
  auditLogs: 'customer_audit_logs',
  performances: 'performances',
  performanceAuditLogs: 'performance_audit_logs',
});

function ensureOnline(): void {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('인터넷 연결이 끊겨 저장할 수 없습니다. 연결 상태를 확인한 후 다시 시도해 주세요.');
  }
}

function sanitizeDocSegment(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function normalizePhoneNumber(phone: string): string {
  return (phone || '').replace(/\D/g, '');
}

/**
 * Formats Korean phone numbers with automatic hyphens while preserving digits only.
 * Primarily handles mobile numbers (010-1234-5678 / 010-123-4567) and 02 area codes.
 */
export function formatPhoneNumberInput(raw: string): string {
  const digits = normalizePhoneNumber(raw).slice(0, 11);
  if (!digits) return '';

  if (digits.startsWith('02')) {
    const trimmed = digits.slice(0, 10);
    if (trimmed.length <= 2) return trimmed;
    if (trimmed.length <= 5) return `${trimmed.slice(0, 2)}-${trimmed.slice(2)}`;
    if (trimmed.length <= 9) {
      return `${trimmed.slice(0, 2)}-${trimmed.slice(2, 5)}-${trimmed.slice(5)}`;
    }
    return `${trimmed.slice(0, 2)}-${trimmed.slice(2, 6)}-${trimmed.slice(6, 10)}`;
  }

  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  if (digits.length <= 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7, 11)}`;
}

export function maskPhoneNumber(phone: string): string {
  const digits = normalizePhoneNumber(phone);
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}-****-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    if (digits.startsWith('02')) {
      return `${digits.slice(0, 2)}-****-${digits.slice(6)}`;
    }
    return `${digits.slice(0, 3)}-***-${digits.slice(6)}`;
  }
  if (digits.length >= 7) {
    return `${digits.slice(0, 3)}-****-${digits.slice(-2)}`;
  }
  if (digits.length > 2) {
    return `${digits.slice(0, 2)}${'*'.repeat(digits.length - 2)}`;
  }
  return '***';
}

export function resolveViewerScope(
  isAdmin: boolean,
  isTeamLeader: boolean,
  mode: 'portal' | 'all'
): CrmViewerScope {
  if (mode === 'all' && isAdmin) return 'all';
  if (isTeamLeader) return 'team';
  return 'own';
}

/**
 * Matches an exact team from the existing teams collection by name.
 * Never fabricates a teamId if no exact match exists.
 */
export function resolveTeamMatch(
  teamName: string,
  teams: CompanyTeam[]
): { teamName: string; teamId?: string } {
  const trimmed = (teamName || '').trim();
  const matched = teams.find((t) => t.name === trimmed);
  return {
    teamName: trimmed,
    teamId: matched?.id || undefined,
  };
}

function emitCustomersUpdated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('leedo_customers_updated'));
}

function emitPerformancesUpdated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('leedo_performances_updated'));
}

/**
 * Loads minimal active employee info for CRM selectors WITHOUT calling getAllUsers(),
 * avoiding downloading loginPassword into the localStorage cache (`leedo_users`).
 * Read-only lookup against `users`.
 */
export async function getCrmAssignableUsers(
  viewer: UserProfile,
  scope: CrmViewerScope
): Promise<CrmEmployeeOption[]> {
  const selfOption: CrmEmployeeOption = {
    uid: viewer.uid,
    name: viewer.name,
    employeeNumber: viewer.employeeNumber,
    loginId: viewer.loginId,
    team: viewer.team || viewer.department || '',
    department: viewer.department,
    position: String(viewer.position || ''),
    status: viewer.status,
    role: viewer.role,
  };

  if (scope === 'own') {
    return [selfOption];
  }

  let q;
  if (scope === 'team') {
    const viewerTeam = (viewer.team || viewer.department || '').trim();
    if (!viewerTeam) return [selfOption];
    q = query(collection(db, 'users'), where('team', '==', viewerTeam));
  } else {
    q = collection(db, 'users');
  }

  const snap = await getDocs(q);
  const map = new Map<string, CrmEmployeeOption>();
  map.set(selfOption.uid, selfOption);

  snap.docs.forEach((d) => {
    const raw = d.data() as Record<string, unknown>;
    const status = String(raw.status || '') as UserProfile['status'];
    if (status !== 'active') return;
    const uid = String(raw.uid || d.id);
    const team = String(raw.team || raw.department || '');
    map.set(uid, {
      uid,
      name: String(raw.name || ''),
      employeeNumber: raw.employeeNumber ? String(raw.employeeNumber) : undefined,
      loginId: raw.loginId ? String(raw.loginId) : undefined,
      team,
      department: raw.department ? String(raw.department) : undefined,
      position: String(raw.position || ''),
      status,
      role: raw.role === 'admin' ? 'admin' : 'employee',
    });
  });

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

function filterCustomersByScope(
  list: Customer[],
  viewer: UserProfile,
  scope: CrmViewerScope,
  includeDeleted = false
): Customer[] {
  const base = includeDeleted ? list : list.filter((c) => !c.isDeleted);
  if (scope === 'all') return base;
  if (scope === 'team') {
    const viewerTeam = (viewer.team || viewer.department || '').trim();
    return base.filter(
      (c) =>
        c.employeeId === viewer.uid ||
        (viewerTeam !== '' && c.teamName === viewerTeam)
    );
  }
  return base.filter((c) => c.employeeId === viewer.uid);
}

/**
 * Fetches customers scoped to the viewer's role from production CRM collections.
 */
export async function getCustomersByScope(
  viewer: UserProfile,
  scope: CrmViewerScope,
  includeDeleted = false
): Promise<Customer[]> {
  const cols = PROD_COLLECTIONS;
  let q;
  if (scope === 'all') {
    q = collection(db, cols.customers);
  } else if (scope === 'team') {
    const viewerTeam = (viewer.team || viewer.department || '').trim();
    if (viewerTeam) {
      q = query(collection(db, cols.customers), where('teamName', '==', viewerTeam));
    } else {
      q = query(collection(db, cols.customers), where('employeeId', '==', viewer.uid));
    }
  } else {
    q = query(collection(db, cols.customers), where('employeeId', '==', viewer.uid));
  }

  const snap = await getDocs(q);
  const rawList = snap.docs.map((d) => ({ ...(d.data() as Customer), id: d.id }));

  if (scope === 'team') {
    const ownSnap = await getDocs(
      query(collection(db, cols.customers), where('employeeId', '==', viewer.uid))
    );
    const map = new Map<string, Customer>();
    rawList.forEach((c) => map.set(c.id, c));
    ownSnap.docs.forEach((d) => {
      if (!map.has(d.id)) {
        map.set(d.id, { ...(d.data() as Customer), id: d.id });
      }
    });
    const merged = Array.from(map.values());
    const filtered = filterCustomersByScope(merged, viewer, scope, includeDeleted);
    return filtered.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  const filtered = filterCustomersByScope(rawList, viewer, scope, includeDeleted);
  return filtered.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

/**
 * Checks for duplicate phone numbers within the viewer's authorized scope.
 * When siteId is provided, duplicates are matched by (phoneNormalized + siteId)
 * so the same contact can be registered as a separate customer for a different site.
 */
export async function findDuplicateCustomersByPhone(
  phone: string,
  viewer: UserProfile,
  scope: CrmViewerScope,
  excludeCustomerId?: string,
  siteId?: string
): Promise<Customer[]> {
  const normalized = normalizePhoneNumber(phone);
  if (!normalized) return [];

  if (scope === 'all') {
    const snap = await getDocs(
      query(collection(db, PROD_COLLECTIONS.customers), where('phoneNormalized', '==', normalized))
    );
    return snap.docs
      .map((d) => ({ ...(d.data() as Customer), id: d.id }))
      .filter(
        (c) =>
          !c.isDeleted &&
          c.id !== excludeCustomerId &&
          (!siteId || c.siteId === siteId)
      );
  }

  const scopedCustomers = await getCustomersByScope(viewer, scope, false);
  return scopedCustomers.filter(
    (c) =>
      c.phoneNormalized === normalized &&
      c.id !== excludeCustomerId &&
      (!siteId || c.siteId === siteId)
  );
}

export async function createCustomer(
  input: {
    name: string;
    phone: string;
    employee: CrmEmployeeOption;
    site: ProjectSite;
    teams: CompanyTeam[];
    customerCategory: string;
    interestSites?: string[];
    interestType: string;
    consultationSummary: string;
    funnelSource: string;
    status: Customer['status'];
    contractStage: Customer['contractStage'];
    memo: string;
    registeredDate: string;
  },
  actor: UserProfile,
  scope: CrmViewerScope
): Promise<Customer> {
  ensureOnline();

  const cols = PROD_COLLECTIONS;
  const phoneNormalized = normalizePhoneNumber(input.phone);
  if (!input.name.trim()) throw new Error('고객명을 입력해 주세요.');
  if (!phoneNormalized) throw new Error('연락처를 입력해 주세요.');

  const duplicates = await findDuplicateCustomersByPhone(
    input.phone,
    actor,
    scope,
    undefined,
    input.site.id
  );
  if (duplicates.length > 0) {
    const dup = duplicates[0];
    throw new Error(
      `DUPLICATE_PHONE::조회 권한 범위 내에 동일한 현장과 연락처의 고객이 이미 존재합니다. (${dup.name} / ${dup.siteName} / 담당: ${dup.employeeName})`
    );
  }

  const now = new Date().toISOString();
  const suffix = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const customerId = `cust_${suffix}`;
  const rawTeamName = input.employee.team || input.employee.department || '';
  const teamMatch = resolveTeamMatch(rawTeamName, input.teams);

  const formattedPhone = formatPhoneNumberInput(input.phone);
  const customer: Customer = {
    id: customerId,
    name: input.name.trim(),
    phone: formattedPhone,
    phoneNormalized,
    phoneMasked: maskPhoneNumber(phoneNormalized),
    employeeId: input.employee.uid,
    employeeName: input.employee.name,
    employeeNumber: input.employee.employeeNumber || input.employee.loginId || 'EMP',
    teamName: teamMatch.teamName,
    ...(teamMatch.teamId ? { teamId: teamMatch.teamId } : {}),
    siteId: input.site.id,
    siteName: input.site.name,
    customerCategory: input.customerCategory || '일반 문의',
    interestSites:
      input.interestSites && input.interestSites.length > 0
        ? input.interestSites
        : [input.site.name],
    interestType: input.interestType.trim(),
    consultationSummary: input.consultationSummary.trim(),
    funnelSource: input.funnelSource || '기타',
    status: input.status || '상담완료',
    contractStage: input.contractStage || '상담 전',
    memo: input.memo.trim(),
    registeredDate: input.registeredDate || now.slice(0, 10),
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
    createdBy: actor.uid,
    createdByName: actor.name,
  };

  const auditId = `clog_${suffix}`;
  const auditLog: CustomerAuditLog = {
    id: auditId,
    customerId,
    action: 'create',
    performedBy: actor.uid,
    performedByName: actor.name,
    performedByTeam: actor.team || actor.department || '',
    details: `고객 신규 등록 (담당: ${customer.employeeName}, 최초 현장: ${customer.siteName})`,
    timestamp: now,
  };

  await setDoc(doc(db, cols.customers, customerId), customer);
  await setDoc(doc(db, cols.auditLogs, auditId), auditLog).catch((err) => {
    console.warn('Customer create audit log failed:', err);
  });

  emitCustomersUpdated();
  return customer;
}

export async function updateCustomerInfo(
  existing: Customer,
  updates: {
    name?: string;
    phone?: string;
    customerCategory?: string;
    interestSites?: string[];
    interestType?: string;
    consultationSummary?: string;
    funnelSource?: string;
    status?: Customer['status'];
    contractStage?: Customer['contractStage'];
    memo?: string;
    employee?: CrmEmployeeOption;
    teams?: CompanyTeam[];
  },
  actor: UserProfile,
  scope: CrmViewerScope
): Promise<Customer> {
  ensureOnline();

  const cols = PROD_COLLECTIONS;
  const now = new Date().toISOString();
  const payload: Record<string, string | string[] | boolean | FieldValue> = { updatedAt: now };
  const localPatch: Partial<Customer> = { updatedAt: now };
  const changedFields: string[] = [];
  let shouldDeleteTeamId = false;

  if (updates.name !== undefined && updates.name.trim() !== existing.name) {
    payload.name = updates.name.trim();
    localPatch.name = updates.name.trim();
    changedFields.push('고객명');
  }

  if (updates.phone !== undefined) {
    const newNorm = normalizePhoneNumber(updates.phone);
    if (!newNorm) throw new Error('올바른 연락처를 입력해 주세요.');
    if (newNorm !== existing.phoneNormalized) {
      const dups = await findDuplicateCustomersByPhone(
        updates.phone,
        actor,
        scope,
        existing.id,
        existing.siteId
      );
      if (dups.length > 0) {
        const dup = dups[0];
        throw new Error(
          `DUPLICATE_PHONE::조회 권한 범위 내에 동일한 현장과 연락처의 고객이 이미 존재합니다. (${dup.name} / ${dup.siteName} / 담당: ${dup.employeeName})`
        );
      }
      const formattedPhone = formatPhoneNumberInput(updates.phone);
      const masked = maskPhoneNumber(newNorm);
      payload.phone = formattedPhone;
      payload.phoneNormalized = newNorm;
      payload.phoneMasked = masked;
      localPatch.phone = formattedPhone;
      localPatch.phoneNormalized = newNorm;
      localPatch.phoneMasked = masked;
      changedFields.push('연락처');
    }
  }

  if (updates.customerCategory !== undefined && updates.customerCategory !== existing.customerCategory) {
    payload.customerCategory = updates.customerCategory;
    localPatch.customerCategory = updates.customerCategory;
    changedFields.push('고객 구분');
  }
  if (updates.interestSites !== undefined) {
    const prevKey = [...(existing.interestSites || [])].sort().join('|');
    const nextKey = [...updates.interestSites].sort().join('|');
    if (prevKey !== nextKey) {
      payload.interestSites = updates.interestSites;
      localPatch.interestSites = updates.interestSites;
      changedFields.push('관심 현장');
    }
  }
  if (updates.interestType !== undefined && updates.interestType.trim() !== existing.interestType) {
    payload.interestType = updates.interestType.trim();
    localPatch.interestType = updates.interestType.trim();
    changedFields.push('관심 타입');
  }
  if (
    updates.consultationSummary !== undefined &&
    updates.consultationSummary.trim() !== existing.consultationSummary
  ) {
    payload.consultationSummary = updates.consultationSummary.trim();
    localPatch.consultationSummary = updates.consultationSummary.trim();
    changedFields.push('상담 내용');
  }
  if (updates.funnelSource !== undefined && updates.funnelSource !== existing.funnelSource) {
    payload.funnelSource = updates.funnelSource;
    localPatch.funnelSource = updates.funnelSource;
    changedFields.push('유입 경로');
  }
  if (updates.status !== undefined && updates.status !== existing.status) {
    payload.status = updates.status;
    localPatch.status = updates.status;
    changedFields.push(`상태(${existing.status}→${updates.status})`);
  }
  if (updates.contractStage !== undefined && updates.contractStage !== existing.contractStage) {
    payload.contractStage = updates.contractStage;
    localPatch.contractStage = updates.contractStage;
    changedFields.push(`계약진행(${existing.contractStage}→${updates.contractStage})`);
  }
  if (updates.memo !== undefined && updates.memo.trim() !== existing.memo) {
    payload.memo = updates.memo.trim();
    localPatch.memo = updates.memo.trim();
    changedFields.push('메모');
  }

  let isAssigneeChanged = false;
  if (updates.employee && updates.employee.uid !== existing.employeeId) {
    const rawTeam = updates.employee.team || updates.employee.department || '';
    const teamMatch = resolveTeamMatch(rawTeam, updates.teams || []);
    const empNum = updates.employee.employeeNumber || updates.employee.loginId || 'EMP';

    payload.employeeId = updates.employee.uid;
    payload.employeeName = updates.employee.name;
    payload.employeeNumber = empNum;
    payload.teamName = teamMatch.teamName;

    localPatch.employeeId = updates.employee.uid;
    localPatch.employeeName = updates.employee.name;
    localPatch.employeeNumber = empNum;
    localPatch.teamName = teamMatch.teamName;

    if (teamMatch.teamId) {
      payload.teamId = teamMatch.teamId;
      localPatch.teamId = teamMatch.teamId;
    } else {
      payload.teamId = deleteField();
      shouldDeleteTeamId = true;
    }

    changedFields.push(`담당자(${existing.employeeName}→${updates.employee.name})`);
    isAssigneeChanged = true;
  }

  if (changedFields.length === 0) {
    return existing;
  }

  await updateDoc(doc(db, cols.customers, existing.id), payload);

  const suffix = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const auditId = `clog_${suffix}`;
  const auditLog: CustomerAuditLog = {
    id: auditId,
    customerId: existing.id,
    action: isAssigneeChanged ? 'assign' : 'update',
    performedBy: actor.uid,
    performedByName: actor.name,
    performedByTeam: actor.team || actor.department || '',
    details: `고객정보 변경: ${changedFields.join(', ')}`,
    timestamp: now,
  };
  await setDoc(doc(db, cols.auditLogs, auditId), auditLog).catch((err) => {
    console.warn('Customer update audit log failed:', err);
  });

  emitCustomersUpdated();

  const nextCustomer: Customer = { ...existing, ...localPatch };
  if (shouldDeleteTeamId) {
    delete nextCustomer.teamId;
  }
  return nextCustomer;
}

export async function softDeleteCustomer(
  customer: Customer,
  actor: UserProfile,
  reason = '사용자 비활성화 처리'
): Promise<void> {
  ensureOnline();

  const cols = PROD_COLLECTIONS;
  const now = new Date().toISOString();

  await updateDoc(doc(db, cols.customers, customer.id), {
    isDeleted: true,
    deletedAt: now,
    deletedBy: actor.uid,
    updatedAt: now,
  });

  const suffix = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const auditId = `clog_${suffix}`;
  const auditLog: CustomerAuditLog = {
    id: auditId,
    customerId: customer.id,
    action: 'deactivate',
    performedBy: actor.uid,
    performedByName: actor.name,
    performedByTeam: actor.team || actor.department || '',
    details: `고객 비활성화(소프트 삭제): ${reason}`,
    timestamp: now,
  };
  await setDoc(doc(db, cols.auditLogs, auditId), auditLog).catch((err) => {
    console.warn('Customer deactivate audit log failed:', err);
  });

  emitCustomersUpdated();
}

export async function getCustomerVisits(customerId: string): Promise<CustomerVisit[]> {
  const snap = await getDocs(
    query(collection(db, PROD_COLLECTIONS.visits), where('customerId', '==', customerId))
  );
  return snap.docs
    .map((d) => ({ ...(d.data() as CustomerVisit), id: d.id }))
    .sort((a, b) => (b.visitDateTime || '').localeCompare(a.visitDateTime || ''));
}

export async function getCustomerSiteVisits(customerId: string): Promise<CustomerSiteVisit[]> {
  const snap = await getDocs(
    query(collection(db, PROD_COLLECTIONS.siteVisits), where('customerId', '==', customerId))
  );
  return snap.docs.map((d) => ({ ...(d.data() as CustomerSiteVisit), id: d.id }));
}

export async function getCustomerAuditLogs(customerId: string): Promise<CustomerAuditLog[]> {
  const snap = await getDocs(
    query(collection(db, PROD_COLLECTIONS.auditLogs), where('customerId', '==', customerId))
  );
  return snap.docs
    .map((d) => ({ ...(d.data() as CustomerAuditLog), id: d.id }))
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
}

const viewedInSession = new Set<string>();

export async function logCustomerViewAudit(
  customer: Customer,
  actor: UserProfile
): Promise<void> {
  const key = `${actor.uid}::${customer.id}`;
  if (viewedInSession.has(key)) return;
  viewedInSession.add(key);

  try {
    const now = new Date().toISOString();
    const suffix = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const auditId = `clog_${suffix}`;
    const auditLog: CustomerAuditLog = {
      id: auditId,
      customerId: customer.id,
      action: 'view',
      performedBy: actor.uid,
      performedByName: actor.name,
      performedByTeam: actor.team || actor.department || '',
      details: '고객 상세정보 조회',
      timestamp: now,
    };
    await setDoc(doc(db, PROD_COLLECTIONS.auditLogs, auditId), auditLog);
  } catch (err) {
    console.warn('Customer view audit log skipped:', err);
  }
}

export interface RecordVisitResult {
  visit: CustomerVisit;
  createdPerformance: boolean;
  performanceId: string | null;
  alreadyProcessed: boolean;
}

/**
 * Records a customer visit and ATOMICALLY creates a visitor PerformanceRecord
 * on the FIRST visit for the (customerId + siteId) combination only.
 * Writes to `customers` / `customer_visits` / `customer_site_visits` /
 * `customer_audit_logs` / `performances` (`perf_crm_...`) / `performance_audit_logs`.
 */
export async function recordCustomerVisit(
  input: {
    visitAttemptId: string;
    customer: Customer;
    site: ProjectSite;
    visitDateTime: string; // YYYY-MM-DDTHH:mm
    assignedEmployee: CrmEmployeeOption;
    teams: CompanyTeam[];
    visitType: CustomerVisit['visitType'];
    consultation: string;
    result: CustomerVisit['result'];
    memo: string;
  },
  actor: UserProfile
): Promise<RecordVisitResult> {
  ensureOnline();

  if (!input.site?.id || !input.site?.name) {
    throw new Error('방문 현장을 선택해 주세요.');
  }
  if (!input.visitDateTime) {
    throw new Error('방문일시를 입력해 주세요.');
  }

  const cols = PROD_COLLECTIONS;
  const visitId = sanitizeDocSegment(input.visitAttemptId);
  const custKey = sanitizeDocSegment(input.customer.id);
  const siteKey = sanitizeDocSegment(input.site.id);

  const siteVisitDocId = `${custKey}__${siteKey}`;
  const performanceId = `perf_crm_${custKey}_${siteKey}`;
  const visitDate = input.visitDateTime.slice(0, 10);
  const yearMonth = visitDate.slice(0, 7);
  const now = new Date().toISOString();

  const rawTeam =
    input.assignedEmployee.team || input.assignedEmployee.department || input.customer.teamName || '';
  const teamMatch = resolveTeamMatch(rawTeam, input.teams);

  const visitRef = doc(db, cols.visits, visitId);
  const siteVisitRef = doc(db, cols.siteVisits, siteVisitDocId);
  const perfRef = doc(db, cols.performances, performanceId);
  const custRef = doc(db, cols.customers, input.customer.id);

  const txResult = await runTransaction(db, async (tx) => {
    const [existingVisitSnap, existingSiteVisitSnap, existingPerfSnap, freshCustSnap] =
      await Promise.all([
        tx.get(visitRef),
        tx.get(siteVisitRef),
        tx.get(perfRef),
        tx.get(custRef),
      ]);

    if (!freshCustSnap.exists()) {
      throw new Error('대상 고객 문서를 찾을 수 없습니다.');
    }
    const freshCust = freshCustSnap.data() as Customer;

    if (existingVisitSnap.exists()) {
      const existingVisit = existingVisitSnap.data() as CustomerVisit;
      return {
        visit: { ...existingVisit, id: existingVisitSnap.id },
        createdPerformance: false,
        performanceId: existingVisit.linkedPerformanceId || null,
        alreadyProcessed: true,
      };
    }

    const isFirstVisitForSite = !existingSiteVisitSnap.exists() && !existingPerfSnap.exists();
    const visitRecord: CustomerVisit = {
      id: visitId,
      customerId: input.customer.id,
      siteId: input.site.id,
      siteName: input.site.name,
      visitDateTime: input.visitDateTime,
      visitDate,
      employeeId: input.assignedEmployee.uid,
      employeeName: input.assignedEmployee.name,
      teamName: teamMatch.teamName,
      ...(teamMatch.teamId ? { teamId: teamMatch.teamId } : {}),
      visitType: isFirstVisitForSite ? input.visitType : input.visitType || '재방문',
      consultation: input.consultation.trim(),
      result: input.result,
      memo: input.memo.trim(),
      isFirstVisitForSite,
      linkedPerformanceId: isFirstVisitForSite ? performanceId : null,
      createdAt: now,
      createdBy: actor.uid,
      createdByName: actor.name,
    };

    tx.set(visitRef, visitRecord);

    const currentLastDate = freshCust.lastVisitDate || '';
    const nextLastDate =
      !currentLastDate || visitDate >= currentLastDate ? visitDate : currentLastDate;
    const currentInterestSites = freshCust.interestSites || [];
    const nextInterestSites = currentInterestSites.includes(input.site.name)
      ? currentInterestSites
      : [...currentInterestSites, input.site.name];

    tx.update(custRef, {
      lastVisitDate: nextLastDate,
      interestSites: nextInterestSites,
      updatedAt: now,
    });

    if (isFirstVisitForSite) {
      const siteVisitRecord: CustomerSiteVisit = {
        id: siteVisitDocId,
        customerId: input.customer.id,
        siteId: input.site.id,
        siteName: input.site.name,
        firstVisitId: visitId,
        firstVisitDate: visitDate,
        performanceId,
        employeeId: input.assignedEmployee.uid,
        employeeName: input.assignedEmployee.name,
        teamName: teamMatch.teamName,
        ...(teamMatch.teamId ? { teamId: teamMatch.teamId } : {}),
        createdAt: now,
      };
      tx.set(siteVisitRef, siteVisitRecord);

      const perfRecord: PerformanceRecord = {
        id: performanceId,
        employeeId: input.assignedEmployee.uid,
        employeeName: input.assignedEmployee.name,
        employeeNumber:
          input.assignedEmployee.employeeNumber || input.assignedEmployee.loginId || 'EMP',
        team: teamMatch.teamName || '팀 미배정',
        siteName: input.site.name,
        type: 'visitor',
        date: visitDate,
        yearMonth,
        visitorCount: 1,
        visitorType: 'new',
        funnelSource: freshCust.funnelSource || '기타',
        status: 'completed',
        memo: `[CRM 최초방문 자동등록] ${input.site.name}`,
        source: 'crm_auto',
        customerId: input.customer.id,
        visitId,
        siteId: input.site.id,
        createdAt: now,
      };
      tx.set(perfRef, perfRecord);

      const perfLogId = `log_crm_${visitId}`;
      const perfAuditLog: PerformanceAuditLog = {
        id: perfLogId,
        performanceId,
        action: 'create',
        performedBy: actor.uid,
        performedByName: actor.name,
        details: `[CRM 최초방문 자동생성] ${input.site.name} 내방실적 1팀 자동 등록`,
        timestamp: now,
      };
      tx.set(doc(db, cols.performanceAuditLogs, perfLogId), perfAuditLog);
    }

    const custAuditId = `clog_visit_${visitId}`;
    const custAuditLog: CustomerAuditLog = {
      id: custAuditId,
      customerId: input.customer.id,
      action: 'visit',
      performedBy: actor.uid,
      performedByName: actor.name,
      performedByTeam: actor.team || actor.department || '',
      details: isFirstVisitForSite
        ? `[최초방문] ${input.site.name} (${visitDate}) - 내방실적 1건 자동 생성 (${performanceId})`
        : `[재방문] ${input.site.name} (${visitDate}) - 방문이력만 추가 (내방실적 중복 생성 없음)`,
      timestamp: now,
    };
    tx.set(doc(db, cols.auditLogs, custAuditId), custAuditLog);

    return {
      visit: visitRecord,
      createdPerformance: isFirstVisitForSite,
      performanceId: isFirstVisitForSite ? performanceId : null,
      alreadyProcessed: false,
    };
  });

  emitCustomersUpdated();
  if (txResult.createdPerformance) {
    emitPerformancesUpdated();
  }

  return txResult;
}

/**
 * Updates a customer's contract progress stage ONLY after a real contract
 * PerformanceRecord has succeeded in Firestore (production mode only when called
 * from PerformanceRegisterModal).
 */
export async function linkContractPerformanceToCustomer(
  customerId: string,
  performanceId: string,
  contractStatus: 'completed' | 'cancelled',
  siteName: string,
  contractIdentifier: string,
  actor: UserProfile
): Promise<void> {
  const cols = PROD_COLLECTIONS;
  const now = new Date().toISOString();
  const nextStage: Customer['contractStage'] =
    contractStatus === 'completed' ? '계약 완료' : '계약 취소';

  const custRef = doc(db, cols.customers, customerId);
  const snap = await getDoc(custRef);
  if (!snap.exists()) {
    throw new Error('연결할 고객 문서를 찾을 수 없습니다.');
  }

  await updateDoc(custRef, {
    contractStage: nextStage,
    status: contractStatus === 'completed' ? '계약완료' : '보류',
    linkedContractPerformanceIds: arrayUnion(performanceId),
    updatedAt: now,
  });

  const auditId = `clog_contract_${performanceId}`;
  const auditLog: CustomerAuditLog = {
    id: auditId,
    customerId,
    action: 'contract_link',
    performedBy: actor.uid,
    performedByName: actor.name,
    performedByTeam: actor.team || actor.department || '',
    details: `실적등록하기 계약실적(${siteName} / ${contractIdentifier}) 저장 성공 → ${nextStage} 연동`,
    timestamp: now,
  };
  await setDoc(doc(db, cols.auditLogs, auditId), auditLog).catch((err) => {
    console.warn('Contract link audit log failed:', err);
  });

  emitCustomersUpdated();
}

/**
 * Reference-only check for manual visitor performance registration.
 */
export async function countCrmAutoVisitorsBySiteAndDate(
  siteName: string,
  date: string
): Promise<CrmAutoVisitorCheckResult> {
  if (!siteName || !date) {
    return { status: 'ok', count: 0 };
  }
  try {
    const snap = await getDocs(
      query(
        collection(db, PROD_COLLECTIONS.performances),
        where('siteName', '==', siteName),
        where('date', '==', date)
      )
    );
    const count = snap.docs.filter((d) => {
      const data = d.data() as PerformanceRecord;
      return data.type === 'visitor' && data.source === 'crm_auto';
    }).length;
    return { status: 'ok', count };
  } catch (err) {
    console.warn('CRM auto visitor reference check failed:', err);
    return {
      status: 'error',
      message:
        'CRM 자동 내방실적 참고 조회에 실패했습니다(인덱스/권한/네트워크 확인 필요). 정상 0건이 아니므로 중복 여부를 직접 확인해 주세요.',
    };
  }
}
