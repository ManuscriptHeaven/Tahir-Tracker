import React, { useState, useEffect, Suspense, lazy } from 'react';
import { NavTab, FinanceTransactionType } from './types';
import {
  getActiveDb,
  switchUserDb,
  checkUserOnboardingStatus,
  checkLegacyDataExists,
  initializeUserWorkspace
} from './db/db';
import { initSyncService, stopAllSyncActivity, syncWithSupabase, getLastSyncedTimestamp } from './services/syncService';
import { getCurrentMonthYearStr } from './utils/dateTime';

// Layout (always visible, loaded up front)
import { Navbar } from './components/layout/Navbar';
import { BottomNav } from './components/layout/BottomNav';
import { TrackerSubNav } from './components/layout/TrackerSubNav';
import { QuickAddSheet, QuickAddAction } from './components/layout/QuickAddSheet';
import type { ReportCategory } from './components/reports/ReportsView';

// The dashboard is the first screen, so it ships in the main bundle.
import { Dashboard } from './components/dashboard/Dashboard';
import { AIFloatingButton } from './components/ai/AIFloatingButton';

// Authentication & Multi-Tenant Onboarding
import { AuthProvider, useAuth } from './context/AuthContext';
import { useTrackerBranding } from './hooks/useTrackerBranding';

// Every other screen and modal is split into its own chunk and only
// downloaded when it is opened, so the app starts faster on phones.
const named = <T extends Record<string, any>, K extends keyof T>(loader: () => Promise<T>, key: K) =>
  lazy(() => loader().then((m) => ({ default: m[key] as React.ComponentType<any> })));

const FinanceTracker = named(() => import('./components/finance/FinanceTracker'), 'FinanceTracker');
const UtilityTracker = named(() => import('./components/utility/UtilityTracker'), 'UtilityTracker');
const LoanTracker = named(() => import('./components/loan/LoanTracker'), 'LoanTracker');
const MilkTracker = named(() => import('./components/milk/MilkTracker'), 'MilkTracker');
const MilkNightCheck = named(() => import('./components/milk/MilkNightCheck'), 'MilkNightCheck');
const PetrolTracker = named(() => import('./components/petrol/PetrolTracker'), 'PetrolTracker');
const RentTracker = named(() => import('./components/rent/RentTracker'), 'RentTracker');
const ReportsView = named(() => import('./components/reports/ReportsView'), 'ReportsView');
const SettingsView = named(() => import('./components/settings/SettingsView'), 'SettingsView');
const AddEditTransactionModal = named(() => import('./components/finance/AddEditTransactionModal'), 'AddEditTransactionModal');
const AIAssistantModal = named(() => import('./components/ai/AIAssistantModal'), 'AIAssistantModal');
const LoginModal = named(() => import('./components/auth/LoginModal'), 'LoginModal');
const AuthWelcomeScreen = named(() => import('./components/auth/AuthWelcomeScreen'), 'AuthWelcomeScreen');
const OnboardingWizard = named(() => import('./components/auth/OnboardingWizard'), 'OnboardingWizard');
const LegacyDataMigrationModal = named(() => import('./components/auth/LegacyDataMigrationModal'), 'LegacyDataMigrationModal');

const ViewLoading: React.FC = () => (
  <div className="flex items-center justify-center py-16" role="status" aria-label="Loading">
    <div className="w-8 h-8 rounded-full border-2 border-[#18E6BE]/30 border-t-[#18E6BE] animate-spin" />
  </div>
);

export const AppContent: React.FC = () => {
  const { trackerName, trackerInitials } = useTrackerBranding();
  useEffect(() => {
    const previousTitle = document.title;
    document.title = trackerName;
    return () => { document.title = previousTitle; };
  }, [trackerName]);
  const isRentMode = (import.meta as any).env?.VITE_APP_MODE === 'rent';
  const [activeTab, setActiveTab] = useState<NavTab>(isRentMode ? 'rent' : 'dashboard');
  // Always open the tracker on the device's current local month.
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthYearStr());
  const [reportCategory, setReportCategory] = useState<ReportCategory>(isRentMode ? 'rent' : 'milk');
  const [isDbReady, setIsDbReady] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [quickTransactionType, setQuickTransactionType] = useState<FinanceTransactionType | null>(null);
  const [isAIAssistantOpen, setIsAIAssistantOpen] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);
  // A form to open straight away after the bottom + button switches tab.
  const [entryRequest, setEntryRequest] = useState<{ kind: 'new_loan' | 'payment' | 'petrol' | 'utility_bill' | 'utility_people'; nonce: number } | null>(null);

  const { isRecoveryMode, recoveryError } = useAuth();

  // Auto-open LoginModal when recovery mode or recovery error is detected from URL
  useEffect(() => {
    if (isRecoveryMode || recoveryError) {
      setIsLoginModalOpen(true);
    }
  }, [isRecoveryMode, recoveryError]);

  useEffect(() => {
    // AuthenticatedWorkspace has already selected and synced this user's database.
    setIsDbReady(true);

    // 3. PWA install prompt handler
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const handleInstallPWA = async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choiceResult = await deferredInstallPrompt.userChoice;
      if (choiceResult.outcome === 'accepted') {
        console.log('User accepted PWA installation');
      }
      setDeferredInstallPrompt(null);
    }
  };

  const openReportWithCategory = (category: ReportCategory) => {
    setReportCategory(category);
    setActiveTab('reports');
  };

  const handleSelectQuickAction = (action: QuickAddAction) => {
    if (action === 'add_expense' || action === 'add_income' || action === 'add_transfer') {
      setQuickTransactionType(action === 'add_income' ? 'income' : action === 'add_transfer' ? 'transfer' : 'expense');
    } else if (action === 'add_loan' || action === 'loan_payment') {
      setActiveTab('loans');
      setEntryRequest({ kind: action === 'add_loan' ? 'new_loan' : 'payment', nonce: Date.now() });
    } else if (action === 'add_petrol') {
      setActiveTab('petrol');
      setEntryRequest({ kind: 'petrol', nonce: Date.now() });
    } else if (action === 'ai_assistant') {
      setIsAIAssistantOpen(true);
    } else if (action === 'manage_persons' || action === 'utility') {
      setActiveTab('utility');
      setEntryRequest({ kind: action === 'utility' ? 'utility_bill' : 'utility_people', nonce: Date.now() });
    } else if (action === 'mark_today_milk') {
      setActiveTab('milk');
    } else {
      setActiveTab(action);
    }
  };

  if (!isDbReady) {
    return (
      <div className="min-h-screen bg-[#071724] text-[#F4F8FB] flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#059669] to-[#18E6BE] text-[#06131F] font-black text-2xl flex items-center justify-center mx-auto shadow-[0_0_25px_rgba(24,230,190,0.35)] animate-pulse">
            {trackerInitials}
          </div>
          <h2 className="font-extrabold text-lg text-[#F4F8FB]">
            {trackerName}
          </h2>
          <p className="text-xs text-[#6F899B]">
            {isRentMode ? 'Loading rental portions & cloud sync...' : 'Loading offline database & cloud sync...'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#071724] text-[#F4F8FB] flex flex-col antialiased selection:bg-[#18E6BE] selection:text-[#06131F] w-full max-w-full overflow-x-clip">
      {/* Top App Bar with Cloud Sync & PWA Install */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        selectedMonth={selectedMonth}
        setSelectedMonth={setSelectedMonth}
        onOpenAI={!isRentMode ? () => setIsAIAssistantOpen(true) : undefined}
        installPrompt={deferredInstallPrompt}
        onInstallPWA={handleInstallPWA}
        onOpenLogin={() => setIsLoginModalOpen(true)}
      />

      {/* Main Content Area */}
      <main 
        className="flex-1 max-w-[1680px] w-full mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-5 pb-28"
        style={{ paddingBottom: 'max(calc(env(safe-area-inset-bottom, 0px) + 6.5rem), 7rem)' }}
      >
        {/* Sub Navigation Switcher only for Full Household Tracker */}
        {!isRentMode && (
          <TrackerSubNav
            activeTab={activeTab}
            setActiveTab={setActiveTab}
          />
        )}

        <Suspense fallback={<ViewLoading />}>
        {isRentMode ? (
          <>
            {activeTab === 'rent' && (
              <RentTracker
                selectedMonth={selectedMonth}
                onOpenReport={() => openReportWithCategory('rent')}
              />
            )}

            {activeTab === 'reports' && (
              <ReportsView
                selectedMonth={selectedMonth}
                setSelectedMonth={setSelectedMonth}
                initialCategory="rent"
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView />
            )}
          </>
        ) : (
          <>
            {activeTab === 'dashboard' && (
              <Dashboard
                selectedMonth={selectedMonth}
                setActiveTab={setActiveTab}
                onOpenReportWithCategory={openReportWithCategory}
              />
            )}

            {activeTab === 'finance' && (
              <FinanceTracker
                selectedMonth={selectedMonth}
                setSelectedMonth={setSelectedMonth}
              />
            )}

            {activeTab === 'utility' && (
              <UtilityTracker
                onOpenReport={() => openReportWithCategory('utility')}
                entryRequest={entryRequest?.kind === 'utility_bill' || entryRequest?.kind === 'utility_people' ? { kind: entryRequest.kind, nonce: entryRequest.nonce } : null}
                onEntryHandled={() => setEntryRequest(null)}
              />
            )}

            {activeTab === 'loans' && (
              <LoanTracker
                onOpenReport={() => openReportWithCategory('loans')}
                entryRequest={entryRequest?.kind === 'new_loan' || entryRequest?.kind === 'payment' ? { kind: entryRequest.kind, nonce: entryRequest.nonce } : null}
                onEntryHandled={() => setEntryRequest(null)}
              />
            )}

            {activeTab === 'milk' && (
              <MilkTracker
                selectedMonth={selectedMonth}
                onOpenReport={() => openReportWithCategory('milk')}
              />
            )}

            {activeTab === 'petrol' && (
              <PetrolTracker
                selectedMonth={selectedMonth}
                onOpenReport={() => openReportWithCategory('petrol')}
                entryRequest={entryRequest?.kind === 'petrol' ? entryRequest : null}
                onEntryHandled={() => setEntryRequest(null)}
              />
            )}

            {activeTab === 'rent' && (
              <RentTracker
                selectedMonth={selectedMonth}
                onOpenReport={() => openReportWithCategory('rent')}
              />
            )}

            {activeTab === 'reports' && (
              <ReportsView
                selectedMonth={selectedMonth}
                setSelectedMonth={setSelectedMonth}
                initialCategory={reportCategory}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView />
            )}
          </>
        )}
        </Suspense>
      </main>

      {!isRentMode && (
        <>
          {/* Floating AI Voice Assistant Button */}
          <AIFloatingButton
            onClick={() => setIsAIAssistantOpen(true)}
          />

          {/* AI Voice & Text Assistant Modal */}
          {isAIAssistantOpen && (
          <Suspense fallback={null}>
          <AIAssistantModal
            isOpen={isAIAssistantOpen}
            onClose={() => setIsAIAssistantOpen(false)}
            onNavigate={(tab: NavTab) => setActiveTab(tab)}
          />
          </Suspense>
          )}

          {/* 10 PM "Aaj doodh pura aaya?" check + Android notification */}
          <Suspense fallback={null}>
            <MilkNightCheck />
          </Suspense>

          {/* Quick Add Bottom Sheet */}
          <QuickAddSheet
            isOpen={isQuickAddOpen}
            onClose={() => setIsQuickAddOpen(false)}
            onSelectAction={handleSelectQuickAction}
          />

          {/* Add a transaction straight from the bottom + button, from any tab */}
          {quickTransactionType !== null && (
          <Suspense fallback={null}>
          <AddEditTransactionModal
            isOpen={quickTransactionType !== null}
            onClose={() => setQuickTransactionType(null)}
            defaultType={quickTransactionType || 'expense'}
          />
          </Suspense>
          )}
        </>
      )}

      {/* Mobile Bottom Navigation */}
      <BottomNav
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenQuickAdd={() => setIsQuickAddOpen(true)}
      />

      {/* Supabase Authentication Modal */}
      {isLoginModalOpen && (
        <Suspense fallback={null}>
          <LoginModal
            isOpen={isLoginModalOpen}
            onClose={() => setIsLoginModalOpen(false)}
            isRentMode={isRentMode}
          />
        </Suspense>
      )}
    </div>
  );
};

export const AuthenticatedWorkspace: React.FC<{ user: any }> = ({ user }) => {
  const [isDbReady, setIsDbReady] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [legacyDataInfo, setLegacyDataInfo] = useState<{ hasLegacy: boolean; recordCount: number } | null>(null);
  const [initialSyncError, setInitialSyncError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let disposed = false;
    let cleanupSync = () => {};

    const setupUserWorkspace = async () => {
      try {
        // 1. Switch Dexie instance to user's private database
        switchUserDb(user.id);

        // Fast path for a phone that has opened this account before: show the
        // saved offline data straight away and let the cloud sync run in the
        // background instead of making the user wait for a full sync each time.
        if (getLastSyncedTimestamp() && await checkUserOnboardingStatus(user.id)) {
          if (disposed) return;
          setInitialSyncError(null);
          setNeedsOnboarding(false);
          setLegacyDataInfo(null);
          cleanupSync = initSyncService();
          setIsDbReady(true);
          return;
        }

        // 2. On a fresh device, restore cloud records before deciding whether
        // this is a new account. Seeding defaults first duplicates cloud data.
        const syncResult = await syncWithSupabase();
        if (disposed) return;
        if (!syncResult.success && navigator.onLine) {
          const localDb = getActiveDb();
          const localRecordCounts = await Promise.all([
            localDb.finance_transactions.count(), localDb.utility_bills.count(),
            localDb.rent_records.count(), localDb.loans.count(),
            localDb.milk_logs.count(), localDb.petrol_refills.count()
          ]);
          if (localRecordCounts.every(count => count === 0)) {
            setInitialSyncError(syncResult.message);
            return;
          }
          // Keep established offline work usable when the cloud is temporarily down.
        }
        setInitialSyncError(null);

        // 3. Check onboarding after the cloud has populated the private DB.
        const onboarded = await checkUserOnboardingStatus(user.id);
        const legacy = await checkLegacyDataExists();
        if (disposed) return;

        if (!onboarded && !legacy.hasLegacy) {
          // Self-service SaaS path: a verified account receives a clean workspace
          // immediately, without requiring an administrator or setup wizard.
          await initializeUserWorkspace(user.id);
          if (disposed) return;
          // Best-effort initial cloud persistence. Normal sync hooks will retry any
          // temporary network failure without blocking the user's local workspace.
          await syncWithSupabase();
          if (disposed) return;
          setNeedsOnboarding(false);
          setLegacyDataInfo(null);
        } else {
          setNeedsOnboarding(false);
          // The old broken sync could populate the shared legacy DB on a phone.
          // Once this account's cloud data is restored, that copy must not be
          // offered for import again.
          setLegacyDataInfo(!onboarded && legacy.hasLegacy ? legacy : null);
        }

        // 4. Attach mutation hooks and resume automatic synchronization.
        cleanupSync = initSyncService();
        setIsDbReady(true);
      } catch (err) {
        console.error('Failed to setup user workspace:', err);
        if (!disposed) setInitialSyncError('Could not load your workspace. Please retry.');
      }
    };

    setupUserWorkspace();

    return () => {
      disposed = true;
      cleanupSync();
      stopAllSyncActivity();
    };
  }, [user.id, retryCount]);

  if (initialSyncError) {
    return (
      <div className="min-h-screen bg-[#071724] text-[#F4F8FB] flex flex-col items-center justify-center gap-4 p-6 text-center">
        <h2 className="text-lg font-bold">Your data could not be loaded</h2>
        <p className="max-w-md text-sm text-[#B4C8D3]">{initialSyncError}</p>
        <button className="rounded-xl bg-[#18E6BE] px-5 py-3 font-semibold text-[#06131F]" onClick={() => { setInitialSyncError(null); setRetryCount(value => value + 1); }}>
          Retry loading data
        </button>
      </div>
    );
  }

  if (!isDbReady) {
    return (
      <div className="min-h-screen bg-[#071724] text-[#F4F8FB] flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#059669] to-[#18E6BE] text-[#06131F] font-black text-2xl flex items-center justify-center mx-auto shadow-[0_0_25px_rgba(24,230,190,0.35)] animate-pulse">
            TT
          </div>
          <h2 className="font-extrabold text-lg text-[#F4F8FB]">Tahir Tracker</h2>
          <p className="text-xs text-[#6F899B]">Initializing your private workspace...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <Suspense fallback={null}>
      {needsOnboarding && (
        <OnboardingWizard
          userId={user.id}
          userEmail={user.email}
          onComplete={() => setNeedsOnboarding(false)}
        />
      )}

      {legacyDataInfo && legacyDataInfo.hasLegacy && !needsOnboarding && (
        <LegacyDataMigrationModal
          userId={user.id}
          recordCount={legacyDataInfo.recordCount}
          isOpen={true}
          onClose={() => { setLegacyDataInfo(null); setNeedsOnboarding(true); }}
          onMigrated={() => setLegacyDataInfo(null)}
        />
      )}
      </Suspense>

      <AppContent key={user.id} />
    </>
  );
};

export const MainAppRouter: React.FC = () => {
  const { isAuthenticated, user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#071724] text-[#F4F8FB] flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#059669] to-[#18E6BE] text-[#06131F] font-black text-2xl flex items-center justify-center mx-auto shadow-[0_0_25px_rgba(24,230,190,0.35)] animate-pulse">
            TT
          </div>
          <h2 className="font-extrabold text-lg text-[#F4F8FB]">Tahir Tracker</h2>
          <p className="text-xs text-[#6F899B]">Checking session security...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#071724]" />}>
        <AuthWelcomeScreen />
      </Suspense>
    );
  }

  return <AuthenticatedWorkspace key={user.id} user={user} />;
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <MainAppRouter />
    </AuthProvider>
  );
};

export default App;
