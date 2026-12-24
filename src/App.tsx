import React, { useState, useEffect, useCallback, lazy, Suspense, Component } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Header } from './components/layout/Header';
import { Sidebar } from './components/layout/Sidebar';
import { LoginView } from './components/auth/LoginView';
import { LeedoLogo } from './components/common/LeedoLogo';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import type { Notice, InternalEvent, ResourceItem } from './types';

// Lazy-loaded views to keep the initial login/shell bundle small
const RegisterView = lazy(() =>
  import('./components/auth/RegisterView').then((m) => ({ default: m.RegisterView }))
);
const PendingApprovalView = lazy(() =>
  import('./components/auth/PendingApprovalView').then((m) => ({ default: m.PendingApprovalView }))
);
const EmployeeDashboard = lazy(() =>
  import('./components/dashboard/EmployeeDashboard').then((m) => ({ default: m.EmployeeDashboard }))
);
const PerformanceRegisterModal = lazy(() =>
  import('./components/performance/PerformanceRegisterModal').then((m) => ({ default: m.PerformanceRegisterModal }))
);
const MyPerformanceList = lazy(() =>
  import('./components/performance/MyPerformanceList').then((m) => ({ default: m.MyPerformanceList }))
);
const PerformanceStats = lazy(() =>
  import('./components/performance/PerformanceStats').then((m) => ({ default: m.PerformanceStats }))
);
const NoticeListView = lazy(() =>
  import('./components/notice/NoticeListView').then((m) => ({ default: m.NoticeListView }))
);
const EventListView = lazy(() =>
  import('./components/events/EventListView').then((m) => ({ default: m.EventListView }))
);
const EmployeeOfTheMonthView = lazy(() =>
  import('./components/employee/EmployeeOfTheMonthView').then((m) => ({ default: m.EmployeeOfTheMonthView }))
);
const ResourceBoardView = lazy(() =>
  import('./components/resources/ResourceBoardView').then((m) => ({ default: m.ResourceBoardView }))
);
const PersonalCalendarView = lazy(() =>
  import('./components/calendar/PersonalCalendarView').then((m) => ({ default: m.PersonalCalendarView }))
);
const OrganizationChartView = lazy(() =>
  import('./components/organization/OrganizationChartView').then((m) => ({ default: m.OrganizationChartView }))
);
const AdminDashboard = lazy(() =>
  import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const AdminEmployeeManagement = lazy(() =>
  import('./components/admin/AdminEmployeeManagement').then((m) => ({ default: m.AdminEmployeeManagement }))
);
const AdminTeamManagement = lazy(() =>
  import('./components/admin/AdminTeamManagement').then((m) => ({ default: m.AdminTeamManagement }))
);
const AdminProjectManagement = lazy(() =>
  import('./components/admin/AdminProjectManagement').then((m) => ({ default: m.AdminProjectManagement }))
);
const AdminPerformancesView = lazy(() =>
  import('./components/admin/AdminPerformancesView').then((m) => ({ default: m.AdminPerformancesView }))
);
const TeamLeaderPerformanceView = lazy(() =>
  import('./components/team/TeamLeaderPerformanceView').then((m) => ({ default: m.TeamLeaderPerformanceView }))
);
const MyProfileView = lazy(() =>
  import('./components/profile/MyProfileView').then((m) => ({ default: m.MyProfileView }))
);
const CustomerManagementView = lazy(() =>
  import('./components/crm/CustomerManagementView').then((m) => ({ default: m.CustomerManagementView }))
);
const ContractCelebrationView = lazy(() =>
  import('./components/community/ContractCelebrationView').then((m) => ({ default: m.ContractCelebrationView }))
);
const VamosLoungeView = lazy(() =>
  import('./components/community/VamosLoungeView').then((m) => ({ default: m.VamosLoungeView }))
);

function ViewLoadingFallback({ dark = false }: { dark?: boolean }) {
  return (
    <div
      className={`flex items-center justify-center ${
        dark ? 'min-h-screen w-full bg-slate-900 text-slate-300' : 'min-h-[280px] w-full text-slate-500'
      }`}
    >
      <div className="flex flex-col items-center gap-3">
        <div
          className={`h-7 w-7 animate-spin rounded-full border-2 border-t-transparent ${
            dark ? 'border-amber-400' : 'border-blue-600'
          }`}
        />
        <span className="text-xs font-semibold">화면을 불러오는 중...</span>
      </div>
    </div>
  );
}

interface ChunkErrorBoundaryState {
  hasError: boolean;
}

class ChunkErrorBoundary extends Component<{ children: React.ReactNode }, ChunkErrorBoundaryState> {
  state: ChunkErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ChunkErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Lazy view load error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[240px] w-full flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
          <p className="text-sm font-bold text-slate-900">화면을 불러오지 못했습니다.</p>
          <p className="text-xs text-slate-500">네트워크 상태를 확인하거나 페이지를 새로고침해 주세요.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-1 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500 cursor-pointer"
          >
            새로고침
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function MainApp() {
  const { profile, loading, isApproved, isPending, isRejected, isDeactivated, isAdmin } = useAuth();
  const [authView, setAuthView] = useState<'login' | 'register'>('login');
  const [activeMenu, setActiveMenu] = useState<string>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // Selected item modals
  const [selectedNotice, setSelectedNotice] = useState<Notice | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<InternalEvent | null>(null);
  const [selectedResource, setSelectedResource] = useState<ResourceItem | null>(null);
  const [selectedCelebrationPostId, setSelectedCelebrationPostId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(null), 3500);
  };

  // Minimal history.pushState / popstate sync for smartphone back button
  const navigateMenu = useCallback((nextMenu: string) => {
    setActiveMenu((prev) => {
      if (prev === nextMenu) return prev;
      if (typeof window !== 'undefined') {
        window.history.pushState({ vamosMenu: nextMenu }, '');
      }
      return nextMenu;
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.history.state || !window.history.state.vamosMenu) {
      window.history.replaceState({ vamosMenu: 'dashboard' }, '');
    }

    const handlePopState = (event: PopStateEvent) => {
      const targetMenu = event.state?.vamosMenu;
      if (typeof targetMenu === 'string') {
        setActiveMenu(targetMenu);
        setSidebarOpen(false);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  // Handle deep-link navigation when user taps a PWA push notification
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ALLOWED_PUSH_MENUS = new Set([
      'contract_celebrations',
      'notices',
      'events',
      'employee_of_the_month',
      'profile',
    ]);

    const applyPushTarget = (menu: string, postId?: string) => {
      if (!ALLOWED_PUSH_MENUS.has(menu)) return;
      if (menu === 'contract_celebrations' && postId) {
        setSelectedCelebrationPostId(postId);
      }
      setActiveMenu(menu);
      setSidebarOpen(false);
    };

    const params = new URLSearchParams(window.location.search);
    const initialMenu = params.get('menu') || '';
    const initialPostId = params.get('postId') || undefined;
    if (initialMenu && ALLOWED_PUSH_MENUS.has(initialMenu)) {
      applyPushTarget(initialMenu, initialPostId);
      params.delete('menu');
      params.delete('postId');
      const nextSearch = params.toString();
      const cleanedUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({ vamosMenu: initialMenu }, '', cleanedUrl);
    }

    const handleServiceWorkerMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'VAMOS_PUSH_NAVIGATE' && typeof data.menu === 'string') {
        applyPushTarget(data.menu, typeof data.postId === 'string' ? data.postId : undefined);
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
      return () => {
        navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
      };
    }
    return undefined;
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-slate-900 text-white">
        <div className="text-center space-y-4">
          <div className="mx-auto flex h-16 w-16 items-center justify-center animate-pulse">
            <LeedoLogo size="lg" showText={false} />
          </div>
          <div className="font-bold text-sm text-slate-200">
            VAMOS 업무포털 로딩 중...
          </div>
          <div className="text-xs text-slate-500">보안 세션 및 권한을 확인하고 있습니다.</div>
        </div>
      </div>
    );
  }

  // Not logged in
  if (!profile) {
    if (authView === 'register') {
      return (
        <ChunkErrorBoundary>
          <Suspense fallback={<ViewLoadingFallback dark />}>
            <RegisterView onBackToLogin={() => setAuthView('login')} />
          </Suspense>
        </ChunkErrorBoundary>
      );
    }
    return <LoginView onGoToRegister={() => setAuthView('register')} />;
  }

  // Logged in but pending, rejected, or deactivated
  if (isPending || isRejected || isDeactivated) {
    return (
      <ChunkErrorBoundary>
        <Suspense fallback={<ViewLoadingFallback dark />}>
          <PendingApprovalView />
        </Suspense>
      </ChunkErrorBoundary>
    );
  }

  // Active Approved User (Employee or Admin)
  return (
    <div className="flex min-h-screen bg-slate-100/80 font-sans text-slate-800 antialiased selection:bg-blue-600 selection:text-white">
      {/* Toast Notification */}
      {successToast && (
        <div className="fixed top-5 right-5 z-50 flex items-center gap-2 rounded-2xl bg-slate-950 text-white px-4 py-3 shadow-2xl border border-amber-400/40 text-xs font-bold animate-in fade-in slide-in-from-top-4">
          <span className="flex h-2 w-2 rounded-full bg-emerald-400"></span>
          <span>{successToast}</span>
        </div>
      )}

      {/* Sidebar */}
      <Sidebar
        activeMenu={activeMenu}
        setActiveMenu={(menu) => {
          if (menu === 'register_performance') {
            setIsRegisterModalOpen(true);
          } else {
            navigateMenu(menu);
          }
        }}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0">
        <Header
          onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
          activeMenu={activeMenu}
          setActiveMenu={navigateMenu}
          onSelectNotice={(n) => {
            setSelectedNotice(n);
            navigateMenu('notices');
          }}
          onSelectEvent={(e) => {
            setSelectedEvent(e);
            navigateMenu('events');
          }}
          onSelectResource={(r) => {
            setSelectedResource(r);
            navigateMenu('resources');
          }}
          onSelectCelebration={(postId) => {
            setSelectedCelebrationPostId(postId);
            navigateMenu('contract_celebrations');
          }}
        />

        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full min-w-0 overflow-x-hidden">
          <ChunkErrorBoundary key={activeMenu}>
            <Suspense fallback={<ViewLoadingFallback />}>
              {activeMenu === 'dashboard' && (
            <EmployeeDashboard
              onOpenRegister={() => setIsRegisterModalOpen(true)}
              onNavigate={navigateMenu}
              onSelectNotice={(n) => {
                setSelectedNotice(n);
                navigateMenu('notices');
              }}
              onSelectEvent={(e) => {
                setSelectedEvent(e);
                navigateMenu('events');
              }}
            />
          )}

          {activeMenu === 'customers' && (
            <CustomerManagementView mode="portal" />
          )}

          {activeMenu === 'my_performance' && (
            <MyPerformanceList onOpenRegister={() => setIsRegisterModalOpen(true)} />
          )}

          {activeMenu === 'performance_stats' && (
            <PerformanceStats isAdminView={false} />
          )}

          {activeMenu === 'resources' && (
            <ResourceBoardView
              initialResource={selectedResource}
              onClearInitialResource={() => setSelectedResource(null)}
            />
          )}

          {activeMenu === 'calendar' && (
            <PersonalCalendarView />
          )}

          {activeMenu === 'organization' && (
            <OrganizationChartView />
          )}

          {activeMenu === 'notices' && (
            <NoticeListView
              initialNotice={selectedNotice}
              onClearInitialNotice={() => setSelectedNotice(null)}
            />
          )}

          {activeMenu === 'events' && (
            <EventListView
              initialEvent={selectedEvent}
              onClearInitialEvent={() => setSelectedEvent(null)}
            />
          )}

          {activeMenu === 'employee_of_the_month' && (
            <EmployeeOfTheMonthView />
          )}

          {activeMenu === 'contract_celebrations' && (
            <ContractCelebrationView
              initialPostId={selectedCelebrationPostId}
              onClearInitialPostId={() => setSelectedCelebrationPostId(null)}
              onShowToast={showToast}
            />
          )}

          {activeMenu === 'vamos_lounge' && (
            <VamosLoungeView onShowToast={showToast} />
          )}

          {activeMenu === 'profile' && (
            <MyProfileView />
          )}

          {/* Team Leader System (팀장 전용 시스템) */}
          {activeMenu === 'team_leader_performances' && (
            <TeamLeaderPerformanceView
              onOpenRegister={() => setIsRegisterModalOpen(true)}
            />
          )}

          {/* Admin Exclusive Views (Accessible by Admins and Executives: 대표, 이사, 본부장) */}
          {activeMenu === 'admin_dashboard' && (
            <AdminDashboard
              onNavigate={navigateMenu}
              onOpenRegister={() => setIsRegisterModalOpen(true)}
            />
          )}

          {activeMenu === 'admin_employees' && (
            <AdminEmployeeManagement />
          )}

          {activeMenu === 'admin_teams' && (
            <AdminTeamManagement />
          )}

          {activeMenu === 'admin_customers' && (
            isAdmin ? (
              <CustomerManagementView mode="all" />
            ) : (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-xs font-bold text-rose-700">
                관리자 전용 메뉴입니다. 접근 권한이 없습니다.
              </div>
            )
          )}

          {activeMenu === 'admin_performances' && (
            <AdminPerformancesView onOpenRegister={() => setIsRegisterModalOpen(true)} />
          )}

          {activeMenu === 'admin_notices' && (
            <NoticeListView />
          )}

          {activeMenu === 'admin_events' && (
            <EventListView />
          )}

          {activeMenu === 'admin_star_employee' && (
            <EmployeeOfTheMonthView />
          )}

              {activeMenu === 'admin_projects' && (
                <AdminProjectManagement />
              )}
            </Suspense>
          </ChunkErrorBoundary>
        </main>
      </div>

      {/* Register Performance Modal */}
      {isRegisterModalOpen && (
        <ChunkErrorBoundary>
          <Suspense fallback={null}>
            <PerformanceRegisterModal
              isOpen={isRegisterModalOpen}
              onClose={() => setIsRegisterModalOpen(false)}
              onSuccess={() => {
                showToast('실적이 데이터베이스에 성공적으로 등록되었습니다.');
              }}
            />
          </Suspense>
        </ChunkErrorBoundary>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MainApp />
      <OfflineIndicator />
    </AuthProvider>
  );
}
