import React, { useState, useEffect } from 'react';
import {
  X,
  FileCheck2,
  Users2,
  AlertCircle,
  CheckCircle2,
  Building,
  HelpCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  registerPerformance,
  checkDuplicateContract,
  getProjectSites,
} from '../../services/db';
import {
  countCrmAutoVisitorsBySiteAndDate,
  getCustomersByScope,
  linkContractPerformanceToCustomer,
  resolveViewerScope,
  type CrmAutoVisitorCheckResult,
} from '../../services/crm';
import type {
  Customer,
  PerformanceRecord,
  PerformanceType,
  VisitorCategory,
  ProjectSite,
} from '../../types';

interface PerformanceRegisterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const FUNNEL_SOURCES = [
  '온라인 / SNS 광고',
  '전화 / 사전 예약',
  '현수막 / 전단 배포',
  '지인 / 기계약자 추천',
  '워킹 / 직접 방문',
  '협력업체 / 중개업소 연계',
  '기타',
];

export const PerformanceRegisterModal: React.FC<PerformanceRegisterModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { profile, isAdmin, isTeamLeader } = useAuth();
  const [projectSites, setProjectSites] = useState<ProjectSite[]>([]);
  const [crmCustomers, setCrmCustomers] = useState<Customer[]>([]);
  const [wantsCustomerLink, setWantsCustomerLink] = useState(false);
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [customersError, setCustomersError] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [crmVisitorCheck, setCrmVisitorCheck] = useState<CrmAutoVisitorCheckResult | null>(null);

  const todayStr = new Date().toISOString().split('T')[0];

  const [perfType, setPerfType] = useState<PerformanceType>('contract');
  const [date, setDate] = useState(todayStr);
  const [siteName, setSiteName] = useState('');

  // Contract specific fields
  const [contractIdentifier, setContractIdentifier] = useState('');
  const [contractCount, setContractCount] = useState<number>(1);
  const [status, setStatus] = useState<'completed' | 'cancelled'>('completed');

  // Visitor specific fields
  const [visitorCount, setVisitorCount] = useState<number>(1);
  const [visitorType, setVisitorType] = useState<VisitorCategory>('new');
  const [funnelSource, setFunnelSource] = useState(FUNNEL_SOURCES[0]);

  // General
  const [memo, setMemo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [linkWarning, setLinkWarning] = useState<string | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);

  useEffect(() => {
    if (isOpen) {
      getProjectSites().then((sites) => {
        if (sites && sites.length > 0) {
          setProjectSites(sites);
          setSiteName(sites[0].name);
        }
      });
      // Reset form (모달 오픈 시 불필요한 CRM customers 전체 조회를 하지 않음)
      setDate(new Date().toISOString().split('T')[0]);
      setContractIdentifier('');
      setContractCount(1);
      setVisitorCount(1);
      setWantsCustomerLink(false);
      setCrmCustomers([]);
      setCustomersError(null);
      setSelectedCustomerId('');
      setCrmVisitorCheck(null);
      setMemo('');
      setError(null);
      setDuplicateWarning(null);
      setLinkWarning(null);
      setShowConfirm(false);
    }
  }, [isOpen]);

  // 계약 실적 탭에서 사용자가 고객 연결 옵션을 직접 선택한 경우에만 CRM 고객 목록을 지연 조회
  useEffect(() => {
    if (!isOpen || perfType !== 'contract' || !wantsCustomerLink || !profile) {
      return;
    }
    let cancelled = false;
    setLoadingCustomers(true);
    setCustomersError(null);
    const crmScope = resolveViewerScope(isAdmin, isTeamLeader, isAdmin ? 'all' : 'portal');
    getCustomersByScope(profile, crmScope)
      .then((list) => {
        if (!cancelled) setCrmCustomers(list);
      })
      .catch((err) => {
        console.warn('CRM customer list lazy load failed:', err);
        if (!cancelled) {
          setCrmCustomers([]);
          setCustomersError('고객 목록을 불러오지 못했습니다. 연결 없이 계약실적을 등록할 수 있습니다.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCustomers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, perfType, wantsCustomerLink, profile, isAdmin, isTeamLeader]);

  useEffect(() => {
    if (!isOpen || perfType !== 'visitor' || !siteName || !date) {
      setCrmVisitorCheck(null);
      return;
    }
    let cancelled = false;
    countCrmAutoVisitorsBySiteAndDate(siteName, date).then((res) => {
      if (!cancelled) setCrmVisitorCheck(res);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, perfType, siteName, date]);

  if (!isOpen) return null;

  const handleValidateAndPreConfirm = async () => {
    setError(null);
    setDuplicateWarning(null);

    if (!date) {
      setError('실적 발생일자를 선택해 주세요.');
      return;
    }
    if (!siteName) {
      setError('분양 현장을 선택해 주세요.');
      return;
    }

    if (perfType === 'contract') {
      if (!contractIdentifier.trim()) {
        setError('동·호수 또는 계약 식별정보를 입력해 주세요. (예: 104동 1205호)');
        return;
      }
      if (!contractCount || contractCount < 1) {
        setError('계약 건수는 1건 이상이어야 합니다.');
        return;
      }

      // Check duplicate contract in this site
      const dup = await checkDuplicateContract(siteName, contractIdentifier.trim());
      if (dup && status === 'completed') {
        setDuplicateWarning(
          `주의: 동일 현장(${siteName})에 이미 완료 처리된 동일 동·호수(${contractIdentifier}) 계약 실적(등록자: ${dup.employeeName})이 존재합니다.`
        );
      }
    } else {
      if (!visitorCount || visitorCount < 1) {
        setError('내방객 수는 1명 이상이어야 합니다.');
        return;
      }
    }

    setShowConfirm(true);
  };

  const handleFinalSubmit = async () => {
    if (!profile) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setError('인터넷 연결이 끊겨 실적을 등록할 수 없습니다. 연결 상태를 확인한 후 다시 시도해 주세요.');
      setShowConfirm(false);
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const perfId = `perf_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const yearMonth = date.substring(0, 7); // e.g. 2026-10

      const record: PerformanceRecord = {
        id: perfId,
        employeeId: profile.uid,
        employeeName: profile.name,
        employeeNumber: profile.employeeNumber || profile.loginId || 'EMP',
        team: profile.team || profile.department || '영업1팀',
        siteName,
        type: perfType,
        date,
        yearMonth,
        status: perfType === 'contract' ? status : 'completed',
        memo: memo.trim(),
        source: 'manual',
        createdAt: new Date().toISOString(),
      };

      const linkedCustomerId =
        perfType === 'contract' && wantsCustomerLink && selectedCustomerId
          ? selectedCustomerId
          : '';

      if (perfType === 'contract') {
        record.contractIdentifier = contractIdentifier.trim();
        record.contractCount = Number(contractCount);
        if (linkedCustomerId) {
          record.customerId = linkedCustomerId;
        }
      } else {
        record.visitorCount = Number(visitorCount);
        record.visitorType = visitorType;
        record.funnelSource = funnelSource;
      }

      await registerPerformance(record, { uid: profile.uid, name: profile.name });

      // Update CRM customer contract stage ONLY after real contract save succeeded
      if (linkedCustomerId) {
        try {
          await linkContractPerformanceToCustomer(
            linkedCustomerId,
            record.id,
            status,
            siteName,
            contractIdentifier.trim(),
            profile
          );
        } catch (linkErr: unknown) {
          console.warn('CRM contract link update failed (performance saved):', linkErr);
          const linkMsg =
            linkErr instanceof Error ? linkErr.message : '고객 계약 상태 연동 중 오류가 발생했습니다.';
          setLinkWarning(
            `계약 실적(${record.id})은 정상 저장되었지만, 고객(CRM) 계약 진행 상태 연결에 실패했습니다. 고객 상세 화면에서 상태를 직접 확인해 주세요. (사유: ${linkMsg})`
          );
          onSuccess();
          return;
        }
      }

      onSuccess();
      onClose();
    } catch (err: unknown) {
      console.error(err);
      setError('실적 등록 저장 중 오류가 발생했습니다. 다시 시도해 주세요.');
      setShowConfirm(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-lg rounded-2xl sm:rounded-3xl bg-white shadow-2xl overflow-hidden border border-slate-200 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-900 px-4 sm:px-6 py-3.5 sm:py-4 text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-400 text-slate-950 font-black text-sm">
              +
            </div>
            <div>
              <h3 className="font-bold text-xs sm:text-sm">신규 실적 등록</h3>
              <p className="text-[10px] sm:text-[11px] text-slate-400">
                VAMOS 부동산 분양대행 실적 전산 입력
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="닫기"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              <span className="leading-relaxed keep-all">{error}</span>
            </div>
          )}

          {duplicateWarning && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <span className="leading-relaxed keep-all">{duplicateWarning}</span>
            </div>
          )}

          {linkWarning ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <div className="space-y-1 leading-relaxed keep-all">
                  <div className="font-bold">계약 실적 저장 완료 · 고객 연결 실패</div>
                  <p>{linkWarning}</p>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer min-h-[42px]"
                >
                  확인 후 닫기
                </button>
              </div>
            </div>
          ) : showConfirm ? (
            /* Confirmation step */
            <div className="space-y-4">
              <div className="rounded-xl bg-blue-50 border border-blue-100 p-3.5 sm:p-4 text-xs text-blue-900">
                <div className="flex items-center gap-2 font-bold text-blue-950 mb-1">
                  <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />
                  <span className="keep-all">실적 등록 전 입력 정보를 최종 확인해 주세요</span>
                </div>
                <p className="text-[11px] text-blue-700 leading-relaxed keep-all">
                  저장된 실적은 전산 통계에 즉시 반영되며, 등록 이력(Audit Log)이 기록됩니다.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:p-4 space-y-2 text-xs">
                <div className="flex justify-between border-b border-slate-200/80 pb-2">
                  <span className="text-slate-500">실적 구분:</span>
                  <span className="font-bold text-slate-900">
                    {perfType === 'contract' ? '계약 실적' : '내방객 실적'}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-200/80 pb-2">
                  <span className="text-slate-500">발생 일자:</span>
                  <span className="font-semibold text-slate-800">{date}</span>
                </div>
                <div className="flex justify-between border-b border-slate-200/80 pb-2">
                  <span className="text-slate-500">소속 팀:</span>
                  <span className="font-semibold text-slate-800">{profile?.team || '영업팀'}</span>
                </div>
                <div className="flex justify-between border-b border-slate-200/80 pb-2">
                  <span className="text-slate-500">분양 현장명:</span>
                  <span className="font-semibold text-slate-800">{siteName}</span>
                </div>
                {perfType === 'contract' ? (
                  <>
                    <div className="flex justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-slate-500">동·호수 (식별정보):</span>
                      <span className="font-mono font-bold text-blue-600">{contractIdentifier}</span>
                    </div>
                    <div className="flex justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-slate-500">계약 건수:</span>
                      <span className="font-bold text-slate-900">{contractCount}건</span>
                    </div>
                    <div className="flex justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-slate-500">진행 상태:</span>
                      <span className={`font-bold ${status === 'completed' ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {status === 'completed' ? '계약 완료' : '계약 취소'}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-slate-500">내방객 수:</span>
                      <span className="font-bold text-blue-600">{visitorCount}명</span>
                    </div>
                    <div className="flex justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-slate-500">내방 구분:</span>
                      <span className="font-semibold text-slate-800">
                        {visitorType === 'new' ? '신규 내방' : '재방문'}
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-slate-200/80 pb-2">
                      <span className="text-slate-500">유입 경로:</span>
                      <span className="font-semibold text-slate-800">{funnelSource}</span>
                    </div>
                  </>
                )}
                {memo && (
                  <div className="flex justify-between pt-1">
                    <span className="text-slate-500 shrink-0 mr-2">특이 메모:</span>
                    <span className="font-medium text-slate-700 text-right truncate">
                      {memo}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowConfirm(false)}
                  className="w-full sm:flex-1 rounded-xl border border-slate-300 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer min-h-[42px]"
                >
                  수정하기
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleFinalSubmit}
                  className="w-full sm:flex-1 rounded-xl bg-blue-600 py-2.5 text-xs font-bold text-white shadow-md hover:bg-blue-500 transition-colors disabled:opacity-60 cursor-pointer min-h-[42px]"
                >
                  {submitting ? '저장 중...' : '확인 및 최종 저장'}
                </button>
              </div>
            </div>
          ) : (
            /* Input Form */
            <div className="space-y-4">
              {/* Performance Type Tab Switcher */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  실적 구분 <span className="text-rose-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPerfType('contract')}
                    className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition-all cursor-pointer min-h-[42px] ${
                      perfType === 'contract'
                        ? 'border-blue-600 bg-blue-50/70 text-blue-700 shadow-xs'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <FileCheck2 className="h-4 w-4 shrink-0" />
                    <span>계약 실적</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPerfType('visitor')}
                    className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition-all cursor-pointer min-h-[42px] ${
                      perfType === 'visitor'
                        ? 'border-blue-600 bg-blue-50/70 text-blue-700 shadow-xs'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Users2 className="h-4 w-4 shrink-0" />
                    <span>내방객 실적</span>
                  </button>
                </div>
              </div>

              {/* Date & Site */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    발생 일자 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 sm:py-2 text-xs text-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    분양 현장 <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={siteName}
                    onChange={(e) => setSiteName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 sm:py-2 text-xs text-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                  >
                    {projectSites.length > 0 ? (
                      projectSites.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))
                    ) : (
                      <option value="힐스테이트 센트럴 송도">힐스테이트 센트럴 송도</option>
                    )}
                  </select>
                </div>
              </div>

              {/* Dynamic fields based on perfType */}
              {perfType === 'contract' ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 sm:p-4 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <FileCheck2 className="h-4 w-4 text-blue-600 shrink-0" />
                    <span>계약 세부 항목</span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      동·호수 또는 계약 식별정보 <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={contractIdentifier}
                      onChange={(e) => setContractIdentifier(e.target.value)}
                      placeholder="예: 104동 1205호, 근생 102호"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 sm:py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none font-medium"
                    />
                    <p className="mt-1 text-[10px] sm:text-[11px] text-slate-500 keep-all">
                      * 고객 개인정보 보호를 위해 고객 실명/주민번호는 입력하지 마시고 동·호수만 입력해 주세요.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        계약 건수 <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="50"
                        value={contractCount}
                        onChange={(e) => setContractCount(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 sm:py-2 text-xs text-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        진행 상태 <span className="text-rose-500">*</span>
                      </label>
                      <select
                        value={status}
                        onChange={(e) => setStatus(e.target.value as 'completed' | 'cancelled')}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 sm:py-2 text-xs text-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                      >
                        <option value="completed">계약 완료</option>
                        <option value="cancelled">계약 취소</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={wantsCustomerLink}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setWantsCustomerLink(checked);
                          if (!checked) {
                            setSelectedCustomerId('');
                            setCustomersError(null);
                          }
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>고객관리(CRM) 고객과 연결하기 (선택)</span>
                    </label>

                    {wantsCustomerLink && (
                      <div className="pt-1 space-y-1.5">
                        {loadingCustomers ? (
                          <div className="text-[11px] text-slate-500">고객 목록을 불러오는 중...</div>
                        ) : customersError ? (
                          <div className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
                            <span>{customersError}</span>
                          </div>
                        ) : crmCustomers.length === 0 ? (
                          <div className="text-[11px] text-slate-500">
                            연결 가능한 고객이 없습니다. (연결 없이도 계약실적 등록 가능)
                          </div>
                        ) : (
                          <select
                            value={selectedCustomerId}
                            onChange={(e) => setSelectedCustomerId(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 sm:py-2 text-xs text-slate-800 focus:border-blue-500 outline-none"
                          >
                            <option value="">연결 안 함 (기존 방식)</option>
                            {crmCustomers.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.phoneMasked}) · {c.siteName}
                              </option>
                            ))}
                          </select>
                        )}
                        <p className="text-[10px] text-slate-500">
                          * 실제 계약실적 저장이 성공한 경우에만 해당 고객의 계약 진행 상태가 연동됩니다.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 sm:p-4 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Users2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>내방객 세부 항목</span>
                  </div>

                  {crmVisitorCheck?.status === 'ok' && crmVisitorCheck.count > 0 && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                      <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                      <span className="leading-relaxed">
                        <strong>참고 안내:</strong> 동일 현장·일자({date})에 CRM 최초방문으로 자동 생성된 내방실적 <strong>{crmVisitorCheck.count}건</strong>이 있습니다. 수동 내방실적에는 고객 식별 정보가 없어 정확한 중복 여부를 자동 판별할 수 없으므로, 중복 집계 여부를 직접 확인 후 등록해 주세요.
                      </span>
                    </div>
                  )}

                  {crmVisitorCheck?.status === 'error' && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                      <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                      <span className="leading-relaxed">
                        <strong>중복 확인 불가:</strong> {crmVisitorCheck.message} (0건으로 간주하지 않고 안내합니다. 수동 내방실적 등록 자체는 계속 진행할 수 있습니다.)
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        내방 등록 단위 <span className="text-emerald-600 font-bold">(1팀 유치)</span>
                      </label>
                      <div className="flex items-center rounded-xl border border-emerald-300 bg-emerald-50/60 px-3 py-2 text-xs font-bold text-emerald-900">
                        <span>1팀 유치</span>
                        <span className="text-[10px] text-emerald-700 font-normal ml-auto">
                          1회 등록 = 1팀 집계
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-1">
                        방문 인원수와 상관없이 1회 등록 시 1팀으로 자동 계산됩니다.
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        신규 / 재방문 구분 <span className="text-rose-500">*</span>
                      </label>
                      <select
                        value={visitorType}
                        onChange={(e) => setVisitorType(e.target.value as VisitorCategory)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 sm:py-2 text-xs text-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                      >
                        <option value="new">신규 내방</option>
                        <option value="revisit">재방문 상담</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      유입 경로 (선택)
                    </label>
                    <select
                      value={funnelSource}
                      onChange={(e) => setFunnelSource(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 sm:py-2 text-xs text-slate-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                    >
                      {FUNNEL_SOURCES.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Memo */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  실적 관련 메모 (선택)
                </label>
                <textarea
                  rows={2}
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="상담 특이사항, 청약일정, 프로모션 적용 여부 등"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                />
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full sm:w-auto rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer min-h-[42px]"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={handleValidateAndPreConfirm}
                  className="w-full sm:w-auto rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-md hover:bg-blue-500 transition-colors cursor-pointer min-h-[42px]"
                >
                  내용 확인 및 다음 단계
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

