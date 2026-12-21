import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  User,
  Phone,
  Eye,
  EyeOff,
  Building2,
  CalendarClock,
  History,
  FileCheck2,
  Edit3,
  Save,
  X,
  AlertCircle,
  CheckCircle2,
  Ban,
  Plus,
  MessageSquare,
} from 'lucide-react';
import type {
  CompanyTeam,
  Customer,
  CustomerAuditLog,
  CustomerContractStage,
  CustomerSiteVisit,
  CustomerStatus,
  CustomerVisit,
  CustomerVisitResult,
  CustomerVisitType,
  ProjectSite,
  UserProfile,
} from '../../types';
import {
  formatPhoneNumberInput,
  getCustomerAuditLogs,
  getCustomerSiteVisits,
  getCustomerVisits,
  logCustomerViewAudit,
  recordCustomerVisit,
  softDeleteCustomer,
  updateCustomerInfo,
  type CrmEmployeeOption,
  type CrmViewerScope,
} from '../../services/crm';

interface CustomerDetailPanelProps {
  customer: Customer;
  viewer: UserProfile;
  scope: CrmViewerScope;
  projectSites: ProjectSite[];
  assignableEmployees: CrmEmployeeOption[];
  teams: CompanyTeam[];
  onBack: () => void;
  onCustomerUpdated: (updated: Customer) => void;
  onCustomerDeactivated: (customerId: string) => void;
  onShowToast: (msg: string) => void;
}

const CUSTOMER_STATUSES: CustomerStatus[] = ['상담완료', '계약완료'];

const CONTRACT_STAGES: CustomerContractStage[] = [
  '상담 전',
  '상담 진행',
  '계약 협의',
  '계약 완료',
  '계약 취소',
];

const VISIT_TYPES: CustomerVisitType[] = ['최초 방문', '재방문', '사전 예약 방문', '워크인'];
const VISIT_RESULTS: CustomerVisitResult[] = [
  '관심 높음',
  '추가 상담 필요',
  '계약 협의',
  '보류',
  '기타',
];

const CUSTOMER_CATEGORIES = ['일반 문의', '실거주', '투자', '법인', '소개 고객', '기타'];
const FUNNEL_SOURCES = [
  '온라인 / SNS 광고',
  '전화 / 사전 예약',
  '현수막 / 전단 배포',
  '지인 / 기계약자 추천',
  '워킹 / 직접 방문',
  '협력업체 / 중개업소 연계',
  '기타',
];

function makeVisitAttemptId(customerId: string): string {
  return `visit_${customerId.slice(-6)}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

function getDefaultDateTimeLocal(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

const ACTION_LABELS: Record<CustomerAuditLog['action'], string> = {
  create: '고객 등록',
  update: '정보 수정',
  assign: '담당자 변경',
  visit: '방문 등록',
  view: '상세 조회',
  contract_link: '계약 연동',
  deactivate: '비활성화',
};

export const CustomerDetailPanel: React.FC<CustomerDetailPanelProps> = ({
  customer,
  viewer,
  scope,
  projectSites,
  assignableEmployees,
  teams,
  onBack,
  onCustomerUpdated,
  onCustomerDeactivated,
  onShowToast,
}) => {
  const [visits, setVisits] = useState<CustomerVisit[]>([]);
  const [siteVisits, setSiteVisits] = useState<CustomerSiteVisit[]>([]);
  const [auditLogs, setAuditLogs] = useState<CustomerAuditLog[]>([]);
  const [loadingSub, setLoadingSub] = useState(true);
  const [showRawPhone, setShowRawPhone] = useState(false);

  // Sub-section tab inside detail page
  const [detailTab, setDetailTab] = useState<'visits' | 'info' | 'logs'>('visits');

  // Edit info state
  const [isEditing, setIsEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    name: customer.name,
    phone: formatPhoneNumberInput(customer.phone),
    customerCategory: customer.customerCategory,
    interestType: customer.interestType || '',
    consultationSummary: customer.consultationSummary || '',
    funnelSource: customer.funnelSource || '기타',
    status: customer.status,
    contractStage: customer.contractStage,
    memo: customer.memo || '',
    employeeId: customer.employeeId,
  });

  // Soft delete confirmation
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [deactivating, setDeactivating] = useState(false);

  // Visit form state + atomic retry key & double-click lock
  const [visitSiteId, setVisitSiteId] = useState(customer.siteId || projectSites[0]?.id || '');
  const [visitDateTime, setVisitDateTime] = useState(getDefaultDateTimeLocal());
  const [visitEmployeeId, setVisitEmployeeId] = useState(customer.employeeId || viewer.uid);
  const [visitType, setVisitType] = useState<CustomerVisitType>('최초 방문');
  const [visitResult, setVisitResult] = useState<CustomerVisitResult>('추가 상담 필요');
  const [visitConsultation, setVisitConsultation] = useState('');
  const [visitMemo, setVisitMemo] = useState('');
  const [visitSaving, setVisitSaving] = useState(false);
  const [visitError, setVisitError] = useState<string | null>(null);
  const [visitNotice, setVisitNotice] = useState<string | null>(null);

  const visitAttemptIdRef = useRef<string>(makeVisitAttemptId(customer.id));
  const visitInFlightRef = useRef<boolean>(false);

  const canEdit =
    scope === 'all' ||
    customer.employeeId === viewer.uid ||
    (scope === 'team' && customer.teamName === (viewer.team || viewer.department || ''));
  const canChangeAssignee = scope === 'all' || scope === 'team';

  const loadSubData = async () => {
    setLoadingSub(true);
    try {
      const [vList, svList, logs] = await Promise.all([
        getCustomerVisits(customer.id),
        getCustomerSiteVisits(customer.id),
        getCustomerAuditLogs(customer.id),
      ]);
      setVisits(vList);
      setSiteVisits(svList);
      setAuditLogs(logs);
    } catch (err) {
      console.error('Failed to load customer detail records:', err);
    } finally {
      setLoadingSub(false);
    }
  };

  useEffect(() => {
    setEditForm({
      name: customer.name,
      phone: formatPhoneNumberInput(customer.phone),
      customerCategory: customer.customerCategory,
      interestType: customer.interestType || '',
      consultationSummary: customer.consultationSummary || '',
      funnelSource: customer.funnelSource || '기타',
      status: customer.status,
      contractStage: customer.contractStage,
      memo: customer.memo || '',
      employeeId: customer.employeeId,
    });
    setVisitSiteId(customer.siteId || projectSites[0]?.id || '');
    setVisitEmployeeId(customer.employeeId || viewer.uid);
    setVisitError(null);
    setVisitNotice(null);
    visitAttemptIdRef.current = makeVisitAttemptId(customer.id);
    loadSubData();
    logCustomerViewAudit(customer, viewer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer.id]);

  // Check whether selected site already has a recorded first visit
  const selectedSiteAlreadyVisited = siteVisits.some((sv) => sv.siteId === visitSiteId);

  useEffect(() => {
    if (selectedSiteAlreadyVisited && visitType === '최초 방문') {
      setVisitType('재방문');
    } else if (!selectedSiteAlreadyVisited && visitType === '재방문') {
      setVisitType('최초 방문');
    }
    // Reset attempt id only when user changes site selection after no error/retry
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSiteAlreadyVisited, visitSiteId]);

  const handleEditPhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const raw = input.value;
    const cursorPos = input.selectionStart ?? raw.length;
    const digitsBeforeCursor = raw.slice(0, cursorPos).replace(/\D/g, '').length;
    const formatted = formatPhoneNumberInput(raw);

    setEditForm((prev) => ({ ...prev, phone: formatted }));

    requestAnimationFrame(() => {
      if (document.activeElement !== input) return;
      if (digitsBeforeCursor === 0) {
        input.setSelectionRange(0, 0);
        return;
      }
      let seen = 0;
      let nextPos = formatted.length;
      for (let i = 0; i < formatted.length; i += 1) {
        if (/\d/.test(formatted[i])) {
          seen += 1;
          if (seen === digitsBeforeCursor) {
            nextPos = i + 1;
            break;
          }
        }
      }
      input.setSelectionRange(nextPos, nextPos);
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setEditError(null);
    setSavingEdit(true);

    try {
      const selectedAssignee = canChangeAssignee
        ? assignableEmployees.find((emp) => emp.uid === editForm.employeeId)
        : undefined;

      const updated = await updateCustomerInfo(
        customer,
        {
          name: editForm.name,
          phone: editForm.phone,
          customerCategory: editForm.customerCategory,
          interestType: editForm.interestType,
          consultationSummary: editForm.consultationSummary,
          funnelSource: editForm.funnelSource,
          status: editForm.status,
          contractStage: editForm.contractStage,
          memo: editForm.memo,
          employee: selectedAssignee,
          teams,
        },
        viewer,
        scope
      );
      onCustomerUpdated(updated);
      setIsEditing(false);
      await loadSubData();
      onShowToast('고객 정보가 수정되었습니다.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '고객 정보 수정 중 오류가 발생했습니다.';
      setEditError(msg.replace('DUPLICATE_PHONE::', ''));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleVisitSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (visitInFlightRef.current || visitSaving) return;

    setVisitError(null);
    setVisitNotice(null);

    const targetSite = projectSites.find((s) => s.id === visitSiteId);
    if (!targetSite) {
      setVisitError('방문 현장을 선택해 주세요.');
      return;
    }

    const assignedEmp: CrmEmployeeOption =
      assignableEmployees.find((emp) => emp.uid === visitEmployeeId) || {
        uid: viewer.uid,
        name: viewer.name,
        employeeNumber: viewer.employeeNumber,
        loginId: viewer.loginId,
        team: viewer.team || viewer.department || '',
        department: viewer.department,
        position: viewer.position ? String(viewer.position) : '',
        status: viewer.status,
        role: viewer.role,
      };

    visitInFlightRef.current = true;
    setVisitSaving(true);

    try {
      const res = await recordCustomerVisit(
        {
          visitAttemptId: visitAttemptIdRef.current,
          customer,
          site: targetSite,
          visitDateTime,
          assignedEmployee: assignedEmp,
          teams,
          visitType,
          consultation: visitConsultation,
          result: visitResult,
          memo: visitMemo,
        },
        viewer
      );

      if (res.alreadyProcessed) {
        setVisitNotice('이미 저장 완료된 방문 요청입니다. 중복 없이 기존 기록을 유지했습니다.');
      } else if (res.createdPerformance) {
        setVisitNotice(
          `[${targetSite.name}] 최초 방문 저장 완료 — 기존 내방실적 1팀이 자동 생성되었습니다. (${res.performanceId})`
        );
        onShowToast('최초 방문 기록 및 내방실적 1건이 자동 생성되었습니다.');
      } else {
        setVisitNotice(
          `[${targetSite.name}] 재방문 이력이 추가되었습니다. (내방실적 중복 생성 없음)`
        );
        onShowToast('재방문 이력이 저장되었습니다.');
      }

      // Compute latest visitDate locally so parent reflects immediately
      const vDate = visitDateTime.slice(0, 10);
      const nextLast = !customer.lastVisitDate || vDate >= customer.lastVisitDate
        ? vDate
        : customer.lastVisitDate;
      const nextInterestSites = customer.interestSites?.includes(targetSite.name)
        ? customer.interestSites
        : [...(customer.interestSites || []), targetSite.name];

      onCustomerUpdated({
        ...customer,
        lastVisitDate: nextLast,
        interestSites: nextInterestSites,
        updatedAt: new Date().toISOString(),
      });

      // Reset form and generate a fresh attempt ID for the NEXT distinct visit
      setVisitConsultation('');
      setVisitMemo('');
      setVisitDateTime(getDefaultDateTimeLocal());
      visitAttemptIdRef.current = makeVisitAttemptId(customer.id);
      await loadSubData();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : '방문이력 저장 중 오류가 발생했습니다. 다시 시도해 주세요.';
      // Keep visitAttemptIdRef unchanged so Retry stays 100% idempotent
      setVisitError(`${msg} (재시도해도 중복 생성되지 않습니다.)`);
    } finally {
      visitInFlightRef.current = false;
      setVisitSaving(false);
    }
  };

  const handleDeactivate = async () => {
    setDeactivating(true);
    try {
      await softDeleteCustomer(customer, viewer, '사용자 비활성화 처리');
      onShowToast('고객이 비활성화(소프트 삭제)되었습니다.');
      onCustomerDeactivated(customer.id);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '비활성화 처리 중 오류가 발생했습니다.';
      setEditError(msg);
    } finally {
      setDeactivating(false);
      setConfirmDeactivate(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 cursor-pointer"
            title="목록으로"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {customer.name}
              </h2>
              <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[10px] font-bold text-blue-800">
                {customer.status}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                계약단계: {customer.contractStage}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-700">
                <Phone className="h-3.5 w-3.5 text-slate-400" />
                {showRawPhone ? formatPhoneNumberInput(customer.phone) : customer.phoneMasked}
                <button
                  type="button"
                  onClick={() => setShowRawPhone((prev) => !prev)}
                  className="ml-1 inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  {showRawPhone ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  {showRawPhone ? '숨김' : '확인'}
                </button>
              </span>
              <span className="inline-flex items-center gap-1">
                <User className="h-3.5 w-3.5 text-slate-400" />
                담당: <strong className="text-slate-700">{customer.employeeName}</strong> ({customer.teamName})
              </span>
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-3.5 w-3.5 text-slate-400" />
                최초 현장: {customer.siteName}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setDetailTab('info');
                setIsEditing(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" />
              정보 수정
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setConfirmDeactivate(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <Ban className="h-3.5 w-3.5" />
              비활성화
            </button>
          )}
        </div>
      </div>

      {/* Inline Soft Delete Confirmation */}
      {confirmDeactivate && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-rose-900">
            <div className="font-bold">고객 비활성화(소프트 삭제) 확인</div>
            <p className="mt-0.5 text-rose-700">
              실제 문서를 영구 삭제하지 않고 목록에서 숨김 처리합니다. 기존 방문이력 및 내방실적은 보존됩니다.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmDeactivate(false)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              취소
            </button>
            <button
              type="button"
              disabled={deactivating}
              onClick={handleDeactivate}
              className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
            >
              {deactivating ? '처리 중...' : '비활성화 확정'}
            </button>
          </div>
        </div>
      )}

      {/* Detail sub-tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setDetailTab('visits')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap cursor-pointer ${
            detailTab === 'visits'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <CalendarClock className="h-3.5 w-3.5" />
          방문이력 및 상담 등록 ({visits.length})
        </button>
        <button
          type="button"
          onClick={() => setDetailTab('info')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap cursor-pointer ${
            detailTab === 'info'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <FileCheck2 className="h-3.5 w-3.5" />
          고객 상세 / 계약 진행 상태
        </button>
        <button
          type="button"
          onClick={() => setDetailTab('logs')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap cursor-pointer ${
            detailTab === 'logs'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          수정 및 조회 이력 ({auditLogs.length})
        </button>
      </div>

      {/* Tab 1: Visits & Atomic First-Visit Registration */}
      {detailTab === 'visits' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          {/* Visit Register Form */}
          <form
            onSubmit={handleVisitSubmit}
            className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3 h-fit"
          >
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
              <Plus className="h-4 w-4 text-blue-600" />
              <span>방문이력 등록</span>
            </div>

            {/* Live first-visit vs revisit rule preview */}
            <div
              className={`rounded-xl border p-3 text-[11px] leading-relaxed ${
                selectedSiteAlreadyVisited
                  ? 'border-slate-200 bg-slate-50 text-slate-700'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              {selectedSiteAlreadyVisited ? (
                <span>
                  <strong>동일 현장 재방문 감지:</strong> 이미 최초 방문 기록이 있는 현장입니다. 저장 시 <strong>방문이력만 추가</strong>되며 내방실적은 추가 생성되지 않습니다.
                </span>
              ) : (
                <span>
                  <strong>해당 현장 최초 방문:</strong> 저장 시 방문이력 기록과 동시에 기존 <strong>performances 컬렉션에 내방실적 1팀이 자동 생성</strong>됩니다.
                </span>
              )}
            </div>

            {visitError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{visitError}</span>
              </div>
            )}

            {visitNotice && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{visitNotice}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                방문 현장 <span className="text-rose-500">*</span>
              </label>
              <select
                value={visitSiteId}
                onChange={(e) => {
                  setVisitSiteId(e.target.value);
                  setVisitError(null);
                  setVisitNotice(null);
                  visitAttemptIdRef.current = makeVisitAttemptId(customer.id);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500"
              >
                {projectSites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {siteVisits.some((sv) => sv.siteId === s.id) ? ' (방문 이력 있음)' : ' (최초 방문)'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                방문일시 <span className="text-rose-500">*</span>
              </label>
              <input
                type="datetime-local"
                required
                value={visitDateTime}
                onChange={(e) => setVisitDateTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">담당 직원</label>
                <select
                  value={visitEmployeeId}
                  disabled={!canChangeAssignee}
                  onChange={(e) => setVisitEmployeeId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none disabled:bg-slate-100"
                >
                  {assignableEmployees.map((emp) => (
                    <option key={emp.uid} value={emp.uid}>
                      {emp.name} ({emp.team || emp.department})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">방문 구분</label>
                <select
                  value={visitType}
                  onChange={(e) => setVisitType(e.target.value as CustomerVisitType)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 outline-none"
                >
                  {VISIT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">방문 결과</label>
              <select
                value={visitResult}
                onChange={(e) => setVisitResult(e.target.value as CustomerVisitResult)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none"
              >
                {VISIT_RESULTS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                상담 내용
              </label>
              <textarea
                rows={3}
                value={visitConsultation}
                onChange={(e) => setVisitConsultation(e.target.value)}
                placeholder="상담 내용 입력"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">메모</label>
              <input
                type="text"
                value={visitMemo}
                onChange={(e) => setVisitMemo(e.target.value)}
                placeholder="특이사항 메모"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500"
              />
            </div>

            <button
              type="submit"
              disabled={visitSaving}
              className="w-full rounded-xl bg-blue-600 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              {visitSaving ? '원자적 저장 처리 중...' : '방문이력 저장'}
            </button>
          </form>

          {/* Cumulative Visit History List */}
          <div className="lg:col-span-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                <MessageSquare className="h-4 w-4 text-slate-600" />
                <span>누적 방문이력 ({visits.length}건)</span>
              </div>
              <span className="text-[11px] text-slate-500">
                방문 현장 {siteVisits.length}곳 · 최근 방문: {customer.lastVisitDate || '미방문'}
              </span>
            </div>

            {siteVisits.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pb-1">
                {siteVisits.map((sv) => (
                  <span
                    key={sv.id}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800"
                  >
                    <Building2 className="h-3 w-3" />
                    {sv.siteName} · 최초 {sv.firstVisitDate}
                  </span>
                ))}
              </div>
            )}

            {loadingSub ? (
              <div className="py-10 text-center text-xs text-slate-400">방문이력을 불러오는 중...</div>
            ) : visits.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
                아직 등록된 방문이력이 없습니다. 왼쪽 폼에서 방문을 기록해 주세요.
              </div>
            ) : (
              <div className="space-y-2.5">
                {visits.map((v) => (
                  <div
                    key={v.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-xs text-slate-900">{v.siteName}</span>
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                          {v.visitType}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            v.isFirstVisitForSite
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {v.isFirstVisitForSite ? '최초방문 · 내방실적 자동생성' : '재방문 · 이력 누적'}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500">
                        {v.visitDateTime.replace('T', ' ')}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      담당: <strong className="text-slate-800">{v.employeeName}</strong> ({v.teamName}) · 결과: <strong className="text-blue-700">{v.result}</strong>
                    </div>
                    {v.consultation && (
                      <div className="rounded-lg bg-white border border-slate-200/80 p-2.5 text-xs text-slate-700 whitespace-pre-wrap">
                        {v.consultation}
                      </div>
                    )}
                    {v.memo && (
                      <div className="text-[11px] text-slate-500">메모: {v.memo}</div>
                    )}
                    {v.linkedPerformanceId && (
                      <div className="text-[10px] font-mono text-emerald-700">
                        연동 실적 ID: {v.linkedPerformanceId}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Detailed Info & Edit */}
      {detailTab === 'info' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
            <strong>안내:</strong> 고객관리 화면에서 <strong>계약 진행 상태</strong>만 변경해도 기존 <code>performances</code> 계약실적이 자동 생성되지 않습니다. 실제 계약실적은 기존 <strong>‘실적 등록하기’</strong>에서 등록할 때만 연동됩니다.
          </div>

          {editError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{editError}</span>
            </div>
          )}

          {isEditing ? (
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">고객명</label>
                  <input
                    type="text"
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">연락처</label>
                  <input
                    type="tel"
                    inputMode="tel"
                    required
                    value={editForm.phone}
                    onChange={handleEditPhoneChange}
                    placeholder="010-1234-5678"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">고객 상태</label>
                  <select
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm({ ...editForm, status: e.target.value as CustomerStatus })
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none"
                  >
                    {!CUSTOMER_STATUSES.includes(editForm.status) && (
                      <option value={editForm.status} disabled hidden>
                        {editForm.status}
                      </option>
                    )}
                    {CUSTOMER_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    계약 진행 상태 (실적 자동 생성 없음)
                  </label>
                  <select
                    value={editForm.contractStage}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        contractStage: e.target.value as CustomerContractStage,
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none"
                  >
                    {CONTRACT_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">담당 직원</label>
                  <select
                    value={editForm.employeeId}
                    disabled={!canChangeAssignee}
                    onChange={(e) => setEditForm({ ...editForm, employeeId: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none disabled:bg-slate-100"
                  >
                    {assignableEmployees.map((emp) => (
                      <option key={emp.uid} value={emp.uid}>
                        {emp.name} ({emp.team || emp.department})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">고객 구분</label>
                  <select
                    value={editForm.customerCategory}
                    onChange={(e) => setEditForm({ ...editForm, customerCategory: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none"
                  >
                    {CUSTOMER_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">관심 타입</label>
                  <input
                    type="text"
                    value={editForm.interestType}
                    onChange={(e) => setEditForm({ ...editForm, interestType: e.target.value })}
                    placeholder="예: 84A, 102B"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">유입 경로</label>
                  <select
                    value={editForm.funnelSource}
                    onChange={(e) => setEditForm({ ...editForm, funnelSource: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none"
                  >
                    {FUNNEL_SOURCES.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">상담 내용 요약</label>
                <textarea
                  rows={3}
                  value={editForm.consultationSummary}
                  onChange={(e) => setEditForm({ ...editForm, consultationSummary: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">메모</label>
                <textarea
                  rows={2}
                  value={editForm.memo}
                  onChange={(e) => setEditForm({ ...editForm, memo: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  취소
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingEdit ? '저장 중...' : '변경사항 저장'}
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <InfoRow label="고객명" value={customer.name} />
              <InfoRow
                label="연락처"
                value={showRawPhone ? formatPhoneNumberInput(customer.phone) : customer.phoneMasked}
                mono
              />
              <InfoRow label="담당 직원" value={`${customer.employeeName} (${customer.teamName})`} />
              <InfoRow label="최초 등록 현장" value={customer.siteName} />
              <InfoRow label="관심 타입" value={customer.interestType || '-'} />
              <InfoRow label="고객 구분" value={customer.customerCategory || '-'} />
              <InfoRow label="유입 경로" value={customer.funnelSource || '-'} />
              <InfoRow label="고객 상태" value={customer.status} />
              <InfoRow label="계약 진행 상태" value={customer.contractStage} />
              <InfoRow label="등록일" value={customer.registeredDate || customer.createdAt.slice(0, 10)} />
              <InfoRow label="최근 방문일" value={customer.lastVisitDate || '미방문'} />
              <div className="sm:col-span-2 rounded-xl bg-slate-50 p-3 border border-slate-100">
                <div className="text-[11px] font-semibold text-slate-500 mb-1">상담 내용</div>
                <div className="text-slate-800 whitespace-pre-wrap">
                  {customer.consultationSummary || '등록된 상담 내용이 없습니다.'}
                </div>
              </div>
              <div className="sm:col-span-2 rounded-xl bg-slate-50 p-3 border border-slate-100">
                <div className="text-[11px] font-semibold text-slate-500 mb-1">메모</div>
                <div className="text-slate-800 whitespace-pre-wrap">{customer.memo || '-'}</div>
              </div>
              <div className="sm:col-span-2 rounded-xl bg-blue-50/60 p-3 border border-blue-100">
                <div className="text-[11px] font-semibold text-blue-800 mb-1">
                  연동된 계약실적 ID (실적 등록하기 저장 성공 건)
                </div>
                {customer.linkedContractPerformanceIds && customer.linkedContractPerformanceIds.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {customer.linkedContractPerformanceIds.map((pid) => (
                      <span
                        key={pid}
                        className="rounded bg-white border border-blue-200 px-2 py-0.5 font-mono text-[10px] text-blue-700"
                      >
                        {pid}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-slate-500">아직 연동된 계약실적이 없습니다.</div>
                )}
              </div>
            </div>
          )}

        </div>
      )}

      {/* Tab 3: Audit Logs */}
      {detailTab === 'logs' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-2.5">
          <div className="font-bold text-sm text-slate-900 mb-1">변경·방문·조회 이력</div>
          {loadingSub ? (
            <div className="py-8 text-center text-xs text-slate-400">이력을 불러오는 중...</div>
          ) : auditLogs.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">기록된 이력이 없습니다.</div>
          ) : (
            auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-white">
                    {ACTION_LABELS[log.action] || log.action}
                  </span>
                  <span className="text-slate-800">{log.details}</span>
                </div>
                <div className="text-[11px] text-slate-500 shrink-0">
                  {log.performedByName} · {new Date(log.timestamp).toLocaleString('ko-KR')}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

const InfoRow: React.FC<{ label: string; value: string; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => (
  <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
    <div className="text-[10px] font-semibold text-slate-500">{label}</div>
    <div className={`mt-0.5 font-semibold text-slate-900 ${mono ? 'font-mono' : ''}`}>{value}</div>
  </div>
);
