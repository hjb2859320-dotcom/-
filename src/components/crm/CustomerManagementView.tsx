import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Users,
  UserPlus,
  Search,
  Building2,
  BarChart3,
  Eye,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getCompanyTeams, getProjectSites } from '../../services/db';
import {
  createCustomer,
  findDuplicateCustomersByPhone,
  formatPhoneNumberInput,
  getCrmAssignableUsers,
  getCustomersByScope,
  normalizePhoneNumber,
  resolveViewerScope,
  type CrmEmployeeOption,
} from '../../services/crm';
import type {
  CompanyTeam,
  Customer,
  CustomerContractStage,
  CustomerStatus,
  ProjectSite,
} from '../../types';
import { CustomerDetailPanel } from './CustomerDetailPanel';

interface CustomerManagementViewProps {
  mode: 'portal' | 'all';
}

const CUSTOMER_STATUSES: CustomerStatus[] = ['상담완료', '계약완료'];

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

export const CustomerManagementView: React.FC<CustomerManagementViewProps> = ({ mode }) => {
  const { profile, isAdmin, isTeamLeader } = useAuth();
  const scope = resolveViewerScope(isAdmin, isTeamLeader, mode);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [users, setUsers] = useState<CrmEmployeeOption[]>([]);
  const [teams, setTeams] = useState<CompanyTeam[]>([]);
  const [projectSites, setProjectSites] = useState<ProjectSite[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'list' | 'register' | 'summary'>('list');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Filters
  const [searchKeyword, setSearchKeyword] = useState('');
  const [filterEmployee, setFilterEmployee] = useState('all');
  const [filterTeam, setFilterTeam] = useState('all');
  const [filterSite, setFilterSite] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterDate, setFilterDate] = useState('');

  // Register form state
  const todayStr = new Date().toISOString().slice(0, 10);
  const [regForm, setRegForm] = useState({
    name: '',
    phone: '',
    employeeId: profile?.uid || '',
    siteId: '',
    customerCategory: '일반 문의',
    interestType: '',
    consultationSummary: '',
    funnelSource: FUNNEL_SOURCES[0],
    status: '상담완료' as CustomerStatus,
    contractStage: '상담 전' as CustomerContractStage,
    memo: '',
    registeredDate: todayStr,
  });
  const [dupWarning, setDupWarning] = useState<Customer | null>(null);
  const [regError, setRegError] = useState<string | null>(null);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);
  const [savingReg, setSavingReg] = useState(false);
  const savingRegRef = useRef(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadData = async () => {
    if (!profile) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [cList, tList, sList, uList] = await Promise.all([
        getCustomersByScope(profile, scope, false),
        getCompanyTeams(),
        getProjectSites(),
        getCrmAssignableUsers(profile, scope),
      ]);

      setCustomers(cList);
      setTeams(tList);
      setProjectSites(sList);
      setUsers(uList);

      if (sList.length > 0 && !regForm.siteId) {
        setRegForm((prev) => ({
          ...prev,
          siteId: sList[0].id,
        }));
      }
    } catch (err) {
      console.error('Failed to load CRM data:', err);
      setLoadError('고객 데이터를 불러오지 못했습니다. 네트워크 상태를 확인해 주세요.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedCustomer(null);
    loadData();
    const handleUpdate = () => loadData();
    window.addEventListener('leedo_customers_updated', handleUpdate);
    return () => window.removeEventListener('leedo_customers_updated', handleUpdate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, scope]);

  const assignableEmployees = useMemo<CrmEmployeeOption[]>(() => {
    if (!profile) return [];
    const selfOpt: CrmEmployeeOption = {
      uid: profile.uid,
      name: profile.name,
      employeeNumber: profile.employeeNumber,
      loginId: profile.loginId,
      team: profile.team || profile.department || '',
      department: profile.department,
      position: String(profile.position || ''),
      status: profile.status,
      role: profile.role,
    };
    if (scope === 'all') return users;
    if (scope === 'team') {
      const myTeam = (profile.team || profile.department || '').trim();
      const teamMembers = users.filter(
        (u) => u.uid === profile.uid || (myTeam !== '' && (u.team || u.department) === myTeam)
      );
      return teamMembers.length > 0 ? teamMembers : [selfOpt];
    }
    return [selfOpt];
  }, [profile, scope, users]);

  const filteredCustomers = useMemo(() => {
    const kw = searchKeyword.trim().toLowerCase();
    const kwDigits = searchKeyword.replace(/\D/g, '');
    return customers.filter((c) => {
      if (filterEmployee !== 'all' && c.employeeId !== filterEmployee) return false;
      if (filterTeam !== 'all' && c.teamName !== filterTeam) return false;
      if (filterSite !== 'all' && c.siteName !== filterSite) {
        return false;
      }
      if (filterStatus !== 'all' && c.status !== filterStatus) return false;
      if (filterDate && c.registeredDate !== filterDate) return false;
      if (kw) {
        const nameMatch = c.name.toLowerCase().includes(kw);
        const phoneMatch =
          c.phoneMasked.toLowerCase().includes(kw) ||
          (kwDigits.length >= 2 && c.phoneNormalized.includes(kwDigits));
        if (!nameMatch && !phoneMatch) return false;
      }
      return true;
    });
  }, [customers, searchKeyword, filterEmployee, filterTeam, filterSite, filterStatus, filterDate]);

  // Team & site summaries (for team leader / admin)
  const employeeSummary = useMemo(() => {
    const map = new Map<string, { name: string; team: string; count: number; visited: number }>();
    customers.forEach((c) => {
      const prev = map.get(c.employeeId) || {
        name: c.employeeName,
        team: c.teamName,
        count: 0,
        visited: 0,
      };
      prev.count += 1;
      if (c.lastVisitDate) prev.visited += 1;
      map.set(c.employeeId, prev);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [customers]);

  const siteSummary = useMemo(() => {
    const map = new Map<string, { site: string; count: number; visited: number }>();
    customers.forEach((c) => {
      const key = c.siteName || '미지정';
      const prev = map.get(key) || { site: key, count: 0, visited: 0 };
      prev.count += 1;
      if (c.lastVisitDate) prev.visited += 1;
      map.set(key, prev);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [customers]);

  const handleCheckPhoneDuplicate = async () => {
    setDupWarning(null);
    if (!profile || !normalizePhoneNumber(regForm.phone)) return;
    try {
      const dups = await findDuplicateCustomersByPhone(
        regForm.phone,
        profile,
        scope,
        undefined,
        regForm.siteId || undefined
      );
      if (dups.length > 0) setDupWarning(dups[0]);
    } catch (err) {
      console.warn('Duplicate check error:', err);
    }
  };

  useEffect(() => {
    if (!profile || activeTab !== 'register') return;
    const normalized = normalizePhoneNumber(regForm.phone);
    if (normalized.length < 10 || !regForm.siteId) return;
    const timer = window.setTimeout(() => {
      handleCheckPhoneDuplicate();
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regForm.phone, regForm.siteId, profile?.uid, activeTab, scope]);

  const handleRegPhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const raw = input.value;
    const cursorPos = input.selectionStart ?? raw.length;
    const digitsBeforeCursor = raw.slice(0, cursorPos).replace(/\D/g, '').length;
    const formatted = formatPhoneNumberInput(raw);

    setRegForm((prev) => ({ ...prev, phone: formatted }));
    setDupWarning(null);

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

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || savingReg || savingRegRef.current) return;

    setRegError(null);
    setRegSuccess(null);
    setDupWarning(null);

    const targetSite = projectSites.find((s) => s.id === regForm.siteId);
    if (!targetSite) {
      setRegError('최초 등록 현장을 선택해 주세요.');
      return;
    }

    const assignedEmployee =
      assignableEmployees.find((emp) => emp.uid === regForm.employeeId) || profile;

    savingRegRef.current = true;
    setSavingReg(true);
    try {
      const created = await createCustomer(
        {
          name: regForm.name,
          phone: regForm.phone,
          employee: assignedEmployee,
          site: targetSite,
          teams,
          customerCategory: regForm.customerCategory,
          interestType: regForm.interestType,
          consultationSummary: regForm.consultationSummary,
          funnelSource: regForm.funnelSource,
          status: regForm.status,
          contractStage: regForm.contractStage,
          memo: regForm.memo,
          registeredDate: regForm.registeredDate,
        },
        profile,
        scope
      );

      setCustomers((prev) => [created, ...prev]);
      setRegForm((prev) => ({
        ...prev,
        name: '',
        phone: '',
        interestType: '',
        consultationSummary: '',
        memo: '',
        status: '상담완료',
        contractStage: '상담 전',
      }));
      setRegSuccess(`고객(${created.name})이 등록되었습니다. 상세화면에서 방문이력을 추가할 수 있습니다.`);
      showToast('신규 고객이 등록되었습니다.');
      setSelectedCustomer(created);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '고객 등록 중 오류가 발생했습니다.';
      if (msg.startsWith('DUPLICATE_PHONE::')) {
        const dups = await findDuplicateCustomersByPhone(
          regForm.phone,
          profile,
          scope,
          undefined,
          regForm.siteId || undefined
        ).catch(() => []);
        if (dups.length > 0) setDupWarning(dups[0]);
        setRegError(msg.replace('DUPLICATE_PHONE::', ''));
      } else {
        setRegError(msg);
      }
    } finally {
      savingRegRef.current = false;
      setSavingReg(false);
    }
  };

  if (!profile) return null;

  const scopeLabel =
    scope === 'all'
      ? '전체 직원 고객 관리 (관리자 전용)'
      : scope === 'team'
      ? `소속 팀(${profile.team || profile.department}) 전체 고객 관리`
      : '본인 담당 고객 관리';

  if (selectedCustomer) {
    return (
      <div className="space-y-4">
        {toastMsg && (
          <div className="fixed top-5 right-5 z-50 rounded-2xl bg-slate-950 px-4 py-3 text-xs font-bold text-white shadow-xl border border-amber-400/40">
            {toastMsg}
          </div>
        )}
        <CustomerDetailPanel
          customer={selectedCustomer}
          viewer={profile}
          scope={scope}
          projectSites={projectSites}
          assignableEmployees={assignableEmployees}
          teams={teams}
          onBack={() => setSelectedCustomer(null)}
          onCustomerUpdated={(updated) => {
            setSelectedCustomer(updated);
            setCustomers((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
          }}
          onCustomerDeactivated={(id) => {
            setSelectedCustomer(null);
            setCustomers((prev) => prev.filter((c) => c.id !== id));
          }}
          onShowToast={showToast}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {toastMsg && (
        <div className="fixed top-5 right-5 z-50 rounded-2xl bg-slate-950 px-4 py-3 text-xs font-bold text-white shadow-xl border border-amber-400/40">
          {toastMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl p-4 sm:p-6 text-white shadow-lg border bg-gradient-to-r from-[#0F1E36] via-[#162B4E] to-slate-900 border-slate-700/60">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-black bg-amber-400 text-slate-950">
              <Users className="h-3 w-3" />
              {mode === 'all' ? '전체 고객관리' : '고객관리'}
            </span>
            <span className="rounded-full px-2 py-0.5 text-[10px] font-bold border border-emerald-400/40 bg-emerald-500/20 text-emerald-200">
              운영 모드
            </span>
            <span className="text-[11px] text-slate-300">{scopeLabel}</span>
          </div>
          <h1 className="mt-2 text-lg sm:text-xl font-bold tracking-tight">
            {mode === 'all' ? 'VAMOS 전체 고객관리 센터' : 'VAMOS 고객관리 (CRM)'}
          </h1>
          <p className="mt-1 text-xs text-slate-200/90">
            고객 등록, 상담·방문이력 누적 및 현장 최초 방문 시 내방실적 자동 연동을 관리합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => loadData()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800/80 px-3.5 py-2.5 text-xs font-bold text-slate-200 hover:bg-slate-700 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            새로고침
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">조회 가능 고객</div>
          <div className="mt-1.5 text-2xl font-black text-slate-900">
            {customers.length}
            <span className="ml-1 text-xs font-semibold text-slate-500">명</span>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">방문 이력 보유</div>
          <div className="mt-1.5 text-2xl font-black text-emerald-700">
            {customers.filter((c) => !!c.lastVisitDate).length}
            <span className="ml-1 text-xs font-semibold text-slate-500">명</span>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">상담완료</div>
          <div className="mt-1.5 text-2xl font-black text-blue-700">
            {customers.filter((c) => c.status === '상담완료').length}
            <span className="ml-1 text-xs font-semibold text-slate-500">명</span>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">계약완료</div>
          <div className="mt-1.5 text-2xl font-black text-amber-600">
            {
              customers.filter(
                (c) =>
                  c.contractStage === '계약 완료' ||
                  c.status === '계약완료' ||
                  c.status === '계약 완료'
              ).length
            }
            <span className="ml-1 text-xs font-semibold text-slate-500">명</span>
          </div>
        </div>
      </div>

      {/* Internal Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('list')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${
            activeTab === 'list'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Search className="h-3.5 w-3.5" />
          고객목록 및 검색
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('register')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${
            activeTab === 'register'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <UserPlus className="h-3.5 w-3.5" />
          고객등록
        </button>
        {(scope === 'team' || scope === 'all') && (
          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${
              activeTab === 'summary'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            담당자·현장별 현황
          </button>
        )}
      </div>

      {loadError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{loadError}</span>
        </div>
      )}

      {/* TAB 1: Customer List & Search */}
      {activeTab === 'list' && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                placeholder="고객명 또는 연락처 검색"
                className="w-full rounded-xl border border-slate-300 pl-8 pr-3 py-2 text-xs outline-none focus:border-blue-500"
              />
            </div>

            {scope === 'all' && (
              <select
                value={filterTeam}
                onChange={(e) => setFilterTeam(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs outline-none"
              >
                <option value="all">전체 팀</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}

            {scope !== 'own' && (
              <select
                value={filterEmployee}
                onChange={(e) => setFilterEmployee(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs outline-none"
              >
                <option value="all">전체 담당자</option>
                {assignableEmployees.map((emp) => (
                  <option key={emp.uid} value={emp.uid}>
                    {emp.name}
                  </option>
                ))}
              </select>
            )}

            <select
              value={filterSite}
              onChange={(e) => setFilterSite(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs outline-none"
            >
              <option value="all">전체 현장</option>
              {projectSites.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs outline-none"
            >
              <option value="all">전체 상태</option>
              {CUSTOMER_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs outline-none"
              title="등록일 필터"
            />
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">고객명</th>
                  <th className="px-4 py-3 font-semibold">연락처 (마스킹)</th>
                  <th className="px-4 py-3 font-semibold">담당 직원</th>
                  <th className="px-4 py-3 font-semibold">등록 현장</th>
                  <th className="px-4 py-3 font-semibold text-center">상태</th>
                  <th className="px-4 py-3 font-semibold text-center">최근 방문일</th>
                  <th className="px-4 py-3 font-semibold text-center">등록일</th>
                  <th className="px-4 py-3 font-semibold text-center">상세</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-400">
                      고객 목록을 불러오는 중...
                    </td>
                  </tr>
                ) : filteredCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-400">
                      조회 조건에 해당하는 고객이 없습니다.
                    </td>
                  </tr>
                ) : (
                  filteredCustomers.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedCustomer(c)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3 font-bold text-slate-900">{c.name}</td>
                      <td className="px-4 py-3 font-mono text-slate-600">{c.phoneMasked}</td>
                      <td className="px-4 py-3 text-slate-700">
                        <span className="font-semibold">{c.employeeName}</span>
                        <span className="ml-1 text-[11px] text-slate-400">({c.teamName})</span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{c.siteName}</td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex rounded-full bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold text-blue-700">
                          {c.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center text-slate-600">
                        {c.lastVisitDate || '-'}
                      </td>
                      <td className="px-4 py-3 text-center text-slate-500">
                        {c.registeredDate || c.createdAt.slice(0, 10)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCustomer(c);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Eye className="h-3 w-3" />
                          보기
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="block md:hidden divide-y divide-slate-100">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-400">불러오는 중...</div>
            ) : filteredCustomers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                조회 조건에 해당하는 고객이 없습니다.
              </div>
            ) : (
              filteredCustomers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCustomer(c)}
                  className="w-full text-left p-4 space-y-1.5 hover:bg-slate-50 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-sm text-slate-900">{c.name}</span>
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                      {c.status}
                    </span>
                  </div>
                  <div className="font-mono text-xs text-slate-600">{c.phoneMasked}</div>
                  <div className="text-[11px] text-slate-500">
                    담당: {c.employeeName} ({c.teamName}) · 현장: {c.siteName}
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-400 pt-0.5">
                    <span>최근방문: {c.lastVisitDate || '미방문'}</span>
                    <span>등록: {c.registeredDate || c.createdAt.slice(0, 10)}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Customer Registration */}
      {activeTab === 'register' && (
        <form
          onSubmit={handleRegisterSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
            <UserPlus className="h-4 w-4 text-blue-600" />
            <span>신규 고객 등록</span>
          </div>

          {regError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{regError}</span>
            </div>
          )}

          {dupWarning && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1">
              <div className="font-bold">중복 연락처 확인 안내 (자동 덮어쓰기/병합 안 함)</div>
              <p>
                동일 현장·연락처의 고객이 이미 등록되어 있습니다:{' '}
                <strong>{dupWarning.name}</strong> ({dupWarning.phoneMasked}) · 담당: {dupWarning.employeeName} ({dupWarning.teamName})
              </p>
              {customers.some((c) => c.id === dupWarning.id) && (
                <button
                  type="button"
                  onClick={() => setSelectedCustomer(dupWarning)}
                  className="mt-1 inline-flex rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  기존 고객 상세 보기
                </button>
              )}
            </div>
          )}

          {regSuccess && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{regSuccess}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                고객명 <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={regForm.name}
                onChange={(e) => setRegForm({ ...regForm, name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                연락처 <span className="text-rose-500">*</span>
              </label>
              <input
                type="tel"
                inputMode="tel"
                required
                value={regForm.phone}
                onChange={handleRegPhoneChange}
                onBlur={() => handleCheckPhoneDuplicate()}
                placeholder="010-1234-5678"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                담당 직원 <span className="text-rose-500">*</span>
              </label>
              <select
                value={regForm.employeeId}
                disabled={scope === 'own'}
                onChange={(e) => setRegForm({ ...regForm, employeeId: e.target.value })}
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
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                최초 등록 현장 <span className="text-rose-500">*</span>
              </label>
              <select
                value={regForm.siteId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setDupWarning(null);
                  setRegError(null);
                  setRegForm((prev) => ({
                    ...prev,
                    siteId: nextId,
                  }));
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none"
              >
                {projectSites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">고객 구분</label>
              <select
                value={regForm.customerCategory}
                onChange={(e) => setRegForm({ ...regForm, customerCategory: e.target.value })}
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
                value={regForm.interestType}
                onChange={(e) => setRegForm({ ...regForm, interestType: e.target.value })}
                placeholder="예: 84㎡A, 102㎡B"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">유입 경로</label>
              <select
                value={regForm.funnelSource}
                onChange={(e) => setRegForm({ ...regForm, funnelSource: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none"
              >
                {FUNNEL_SOURCES.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">고객 상태</label>
              <select
                value={regForm.status}
                onChange={(e) => setRegForm({ ...regForm, status: e.target.value as CustomerStatus })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none"
              >
                {CUSTOMER_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">등록일</label>
              <input
                type="date"
                value={regForm.registeredDate}
                onChange={(e) => setRegForm({ ...regForm, registeredDate: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">상담 내용</label>
            <textarea
              rows={3}
              value={regForm.consultationSummary}
              onChange={(e) => setRegForm({ ...regForm, consultationSummary: e.target.value })}
              placeholder="상담 내용 입력"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">메모</label>
            <textarea
              rows={2}
              value={regForm.memo}
              onChange={(e) => setRegForm({ ...regForm, memo: e.target.value })}
              placeholder="메모"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setActiveTab('list')}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              목록으로
            </button>
            <button
              type="submit"
              disabled={savingReg}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              {savingReg ? '등록 중...' : '고객 등록'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: Site & Employee Summary (Team Leader / Admin) */}
      {activeTab === 'summary' && (scope === 'team' || scope === 'all') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
              <Users className="h-4 w-4 text-blue-600" />
              <span>담당 직원별 고객 등록 현황</span>
            </div>
            {employeeSummary.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">데이터가 없습니다.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {employeeSummary.map((row) => (
                  <div
                    key={`${row.name}-${row.team}`}
                    className="flex items-center justify-between py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{row.name}</span>
                      <span className="ml-1.5 text-[11px] text-slate-500">{row.team}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-slate-600">등록 {row.count}명</span>
                      <span className="font-bold text-emerald-700">방문 {row.visited}명</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
              <Building2 className="h-4 w-4 text-emerald-600" />
              <span>현장별 고객 방문 현황</span>
            </div>
            {siteSummary.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">데이터가 없습니다.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {siteSummary.map((row) => (
                  <div
                    key={row.site}
                    className="flex items-center justify-between py-2.5 text-xs"
                  >
                    <span className="font-semibold text-slate-900">{row.site}</span>
                    <div className="flex items-center gap-3">
                      <span className="text-slate-600">등록 {row.count}명</span>
                      <span className="font-bold text-emerald-700">방문 {row.visited}명</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
