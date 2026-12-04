import React, { useState, useEffect } from 'react';
import { Home, ListOrdered, PieChart, LayoutGrid, WalletCards, ChevronLeft } from 'lucide-react';
import { processAutoRecurring } from '../../services/recurringService';
import { FinanceOverview } from './FinanceOverview';
import { TransactionsView } from './TransactionsView';
import { AccountsView } from './AccountsView';
import { BudgetsView } from './BudgetsView';
import { CategoriesView } from './CategoriesView';
import { RecurringView } from './RecurringView';
import { GoalsView } from './GoalsView';
import { FinanceReportsView } from './FinanceReportsView';
import { FinanceMoreView } from './FinanceMoreView';
import { CashFlowForecastCard } from './CashFlowForecastCard';
import { SmartVoiceEntryModal } from './SmartVoiceEntryModal';
import { AddEditTransactionModal } from './AddEditTransactionModal';
import { FinanceTransaction, FinanceTransactionType } from '../../types';
import { PageHeader } from '../ui/PageHeader';

export type FinanceSubTab = 
  | 'overview'
  | 'transactions'
  | 'accounts'
  | 'budgets'
  | 'categories'
  | 'recurring'
  | 'goals'
  | 'reports'
  | 'more';

/** Screens opened from the More tab. */
const MORE_SCREENS: Partial<Record<FinanceSubTab, string>> = {
  accounts: 'Accounts',
  budgets: 'Budgets',
  categories: 'Categories',
  recurring: 'Recurring',
  goals: 'Goals'
};

const MAIN_TABS: { id: FinanceSubTab; label: string; icon: typeof Home }[] = [
  { id: 'overview', label: 'Home', icon: Home },
  { id: 'transactions', label: 'Entries', icon: ListOrdered },
  { id: 'reports', label: 'Reports', icon: PieChart },
  { id: 'more', label: 'More', icon: LayoutGrid }
];

interface FinanceTrackerProps {
  selectedMonth: string; // YYYY-MM
  setSelectedMonth: (month: string) => void;
}

export const FinanceTracker: React.FC<FinanceTrackerProps> = ({
  selectedMonth,
  setSelectedMonth
}) => {
  const [activeSubTab, setActiveSubTab] = useState<FinanceSubTab>('overview');
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);

  // Record due auto-recurring items when Finance opens and whenever the app returns to the foreground
  useEffect(() => {
    const run = () => {
      processAutoRecurring().catch(err => console.error('Auto-recurring failed:', err));
    };
    run();
    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalType, setAddModalType] = useState<FinanceTransactionType>('expense');
  const [transactionToEdit, setTransactionToEdit] = useState<FinanceTransaction | null>(null);

  const goTo = (tab: FinanceSubTab) => {
    setActiveSubTab(tab);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  };
  const moreScreenTitle = MORE_SCREENS[activeSubTab];
  const highlightedTab: FinanceSubTab = moreScreenTitle ? 'more' : activeSubTab;

  const handleOpenAddModalWithType = (type: FinanceTransactionType = 'expense') => {
    setTransactionToEdit(null);
    setAddModalType(type);
    setIsAddModalOpen(true);
  };

  const handleSelectTransactionToEdit = (tx: FinanceTransaction) => {
    setTransactionToEdit(tx);
    setIsAddModalOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="no-print">
        <PageHeader
          title="Finance (Hisaab)"
          subtitle="Aamdani, kharcha aur bachat"
          icon={WalletCards}
          selectedMonth={selectedMonth}
          onMonthChange={setSelectedMonth}
        />
      </div>

      <nav
        aria-label="Finance sections"
        className="no-print grid grid-cols-4 gap-1 bg-[#0B1D2C] p-1 rounded-2xl border border-[rgba(70,150,180,0.18)] -mt-2"
      >
        {MAIN_TABS.map(tab => {
          const Icon = tab.icon;
          const isActive = highlightedTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => goTo(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors border ${
                isActive
                  ? 'bg-[rgba(24,230,190,0.12)] text-[#18E6BE] border-[rgba(24,230,190,0.32)]'
                  : 'text-[#A9BDCC] border-transparent hover:bg-[#102638] hover:text-[#F4F8FB]'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {moreScreenTitle && (
        <button
          type="button"
          onClick={() => goTo('more')}
          className="no-print flex items-center gap-1 text-sm font-bold text-[#A9BDCC] hover:text-[#18E6BE]"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" /> More
          <span className="text-[#6F899B] font-semibold">/ {moreScreenTitle}</span>
        </button>
      )}

      {/* 3. ACTIVE SUB-VIEW CONTENT */}
      {activeSubTab === 'overview' && (
        <FinanceOverview
          selectedMonth={selectedMonth}
          onOpenVoiceModal={() => setIsVoiceModalOpen(true)}
          onOpenAddModal={handleOpenAddModalWithType}
          onNavigateToSubTab={goTo}
          onSelectTransactionToEdit={handleSelectTransactionToEdit}
        />
      )}

      {activeSubTab === 'transactions' && (
        <TransactionsView
          selectedMonth={selectedMonth}
          onOpenVoiceModal={() => setIsVoiceModalOpen(true)}
          onOpenAddModal={handleOpenAddModalWithType}
          onSelectTransactionToEdit={handleSelectTransactionToEdit}
        />
      )}

      {activeSubTab === 'accounts' && (
        <AccountsView
          onOpenAddModal={handleOpenAddModalWithType}
        />
      )}

      {activeSubTab === 'budgets' && (
        <BudgetsView
          selectedMonth={selectedMonth}
          onOpenAddModal={() => handleOpenAddModalWithType('expense')}
        />
      )}

      {activeSubTab === 'categories' && (
        <CategoriesView />
      )}

      {activeSubTab === 'recurring' && (
        <div className="space-y-4">
          <RecurringView />
          <CashFlowForecastCard />
        </div>
      )}

      {activeSubTab === 'more' && (
        <FinanceMoreView
          selectedMonth={selectedMonth}
          onNavigate={goTo}
          onOpenTransfer={() => handleOpenAddModalWithType('transfer')}
        />
      )}

      {activeSubTab === 'goals' && (
        <GoalsView />
      )}

      {activeSubTab === 'reports' && (
        <FinanceReportsView
          selectedMonth={selectedMonth}
          setSelectedMonth={setSelectedMonth}
        />
      )}

      {/* 4. MODALS */}
      <SmartVoiceEntryModal
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
        initialType={addModalType}
      />

      <AddEditTransactionModal
        isOpen={isAddModalOpen}
        onClose={() => {
          setIsAddModalOpen(false);
          setTransactionToEdit(null);
        }}
        transactionToEdit={transactionToEdit}
        defaultType={addModalType}
      />
    </div>
  );
};
