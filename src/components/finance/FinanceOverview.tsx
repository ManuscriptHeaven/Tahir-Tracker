import React, { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Minus, Plus, Mic, AlertTriangle, CalendarClock, Clock, ChevronRight } from 'lucide-react';
import { db } from '../../db/db';
import {
  calculateAccountBalances,
  getMonthlyFinanceSummary,
  getCategorySpendingBreakdown,
  getBudgetAdherence
} from '../../services/financeService';
import { addDaysLocalDate, getTodayLocalDateStr } from '../../utils/dateTime';
import { formatCurrency } from '../../utils/formatters';
import { SmartQuickEntryBar } from './SmartQuickEntryBar';
import { FinanceTransaction, FinanceTransactionType } from '../../types';
import { DayGroupList, EMPTY_LIST, financeCard, formatAmount, groupByDay, shortDate, sortNewestFirst } from './financeUi';
import type { FinanceSubTab } from './FinanceTracker';

interface FinanceOverviewProps {
  selectedMonth: string; // YYYY-MM
  onOpenVoiceModal: () => void;
  onOpenAddModal: (type?: FinanceTransactionType) => void;
  onNavigateToSubTab: (tab: FinanceSubTab) => void;
  onSelectTransactionToEdit: (tx: FinanceTransaction) => void;
}

type Alert = { key: string; tone: 'rose' | 'amber'; icon: typeof AlertTriangle; text: string; tab: FinanceSubTab };

const ALERT_TONE = {
  rose: 'bg-rose-500/10 border-rose-500/40 text-rose-300',
  amber: 'bg-amber-500/10 border-amber-500/40 text-amber-300'
};

export const FinanceOverview: React.FC<FinanceOverviewProps> = ({
  selectedMonth,
  onOpenVoiceModal,
  onOpenAddModal,
  onNavigateToSubTab,
  onSelectTransactionToEdit
}) => {
  const accounts = useLiveQuery(() => db.finance_accounts.toArray()) || EMPTY_LIST;
  const categories = useLiveQuery(() => db.finance_categories.toArray()) || EMPTY_LIST;
  const transactions = useLiveQuery(() => db.finance_transactions.toArray()) || EMPTY_LIST;
  const budgets = useLiveQuery(() => db.finance_budgets.toArray()) || EMPTY_LIST;
  const recurring = useLiveQuery(() => db.finance_recurring_transactions.toArray()) || EMPTY_LIST;

  const accountBalances = useMemo(() => calculateAccountBalances(accounts, transactions), [accounts, transactions]);
  const summary = useMemo(
    () => getMonthlyFinanceSummary(transactions, selectedMonth, accountBalances, accounts),
    [transactions, selectedMonth, accountBalances, accounts]
  );
  const categorySpending = useMemo(
    () => getCategorySpendingBreakdown(transactions, categories, selectedMonth).slice(0, 5),
    [transactions, categories, selectedMonth]
  );
  const budgetItems = useMemo(
    () => getBudgetAdherence(budgets, transactions, categories, selectedMonth),
    [budgets, transactions, categories, selectedMonth]
  );

  const monthTx = useMemo(
    () => transactions.filter(tx => tx.transactionDate.startsWith(selectedMonth) && tx.status !== 'cancelled').sort(sortNewestFirst),
    [transactions, selectedMonth]
  );
  const recentGroups = useMemo(() => groupByDay(monthTx.slice(0, 6)), [monthTx]);

  const activeAccounts = accounts.filter(a => a.isActive);

  const alerts = useMemo(() => {
    const list: Alert[] = [];
    budgetItems
      .filter(b => b.status === 'exceeded' || b.status === 'critical')
      .sort((a, b) => b.percentage - a.percentage)
      .forEach(b => {
        list.push({
          key: `b_${b.budget.id}`,
          tone: 'rose',
          icon: AlertTriangle,
          text: b.status === 'exceeded'
            ? `${b.categoryName} budget over by ${formatAmount(Math.abs(b.remainingAmount))}`
            : `${b.categoryName} budget ${b.percentage}% · ${formatAmount(b.remainingAmount)} left`,
          tab: 'budgets'
        });
      });
    const today = getTodayLocalDateStr();
    const soon = addDaysLocalDate(today, 7);
    recurring
      .filter(r => r.isActive && r.nextRunDate <= soon && (r.nextRunDate >= today || !r.autoProcess))
      .sort((a, b) => a.nextRunDate.localeCompare(b.nextRunDate))
      .forEach(r => {
        list.push({
          key: `r_${r.id}`,
          tone: 'amber',
          icon: CalendarClock,
          text: `${r.title} ${formatAmount(r.amount)} · ${r.nextRunDate <= today ? 'due now' : shortDate(r.nextRunDate)}`,
          tab: 'recurring'
        });
      });
    if (summary.pendingCount > 0) {
      list.push({
        key: 'pending',
        tone: 'amber',
        icon: Clock,
        text: `${summary.pendingCount} pending ${summary.pendingCount === 1 ? 'entry' : 'entries'}`,
        tab: 'transactions'
      });
    }
    return list.slice(0, 4);
  }, [budgetItems, recurring, summary.pendingCount]);

  const saved = summary.netSavings;
  const isSaving = saved >= 0;
  const spentShare = summary.monthlyIncome > 0
    ? Math.min(100, Math.round((summary.monthlyExpenses / summary.monthlyIncome) * 100))
    : summary.monthlyExpenses > 0 ? 100 : 0;
  const topCategoryAmount = categorySpending[0]?.totalAmount || 1;

  return (
    <div className="space-y-4 pb-6">
      {/* Month summary */}
      <section
        aria-label="This month"
        className={`rounded-3xl p-4 sm:p-5 border bg-gradient-to-br ${
          isSaving ? 'from-[#0f3a3a] to-[#0B1D2C] border-teal-500/30' : 'from-[#3a1420] to-[#0B1D2C] border-rose-500/30'
        }`}
      >
        <div className={`text-xs font-bold tracking-wide ${isSaving ? 'text-teal-300' : 'text-rose-300'}`}>
          {isSaving ? 'IS MAHINE BACHA · SAVED' : 'IS MAHINE ZYADA KHARCHA · OVERSPENT'}
        </div>
        <div className="text-3xl font-extrabold mt-1 tabular-nums text-[#F4F8FB]">
          {formatCurrency(Math.abs(saved))}
        </div>
        <div className="grid grid-cols-2 gap-2 mt-3">
          <div className="rounded-xl bg-black/20 p-2.5">
            <div className="text-[11px] text-[#A9BDCC]">Aaya (In)</div>
            <div className="font-bold text-[#14E6AA] tabular-nums">{formatAmount(summary.monthlyIncome)}</div>
          </div>
          <div className="rounded-xl bg-black/20 p-2.5">
            <div className="text-[11px] text-[#A9BDCC]">Gaya (Out)</div>
            <div className="font-bold text-[#FF8296] tabular-nums">{formatAmount(summary.monthlyExpenses)}</div>
          </div>
        </div>
        {(summary.monthlyIncome > 0 || summary.monthlyExpenses > 0) && (
          <>
            <div className="mt-3 h-2 rounded-full bg-black/30 overflow-hidden" aria-hidden="true">
              <div className="h-full bg-rose-400 rounded-full" style={{ width: `${spentShare}%` }} />
            </div>
            <div className="text-[11px] text-[#A9BDCC] mt-1">
              {summary.monthlyIncome > 0 ? `Aamdani ka ${spentShare}% kharch hua` : 'Is mahine abhi koi aamdani nahi likhi'}
            </div>
          </>
        )}
      </section>

      {/* Quick add */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => onOpenAddModal('expense')}
          className="rounded-2xl bg-rose-500/15 border border-rose-500/40 py-3 flex flex-col items-center gap-1 text-rose-300 font-bold text-sm active:scale-95 transition-transform"
        >
          <Minus className="w-5 h-5" aria-hidden="true" />Kharcha
        </button>
        <button
          type="button"
          onClick={() => onOpenAddModal('income')}
          className="rounded-2xl bg-teal-500/15 border border-teal-500/40 py-3 flex flex-col items-center gap-1 text-teal-300 font-bold text-sm active:scale-95 transition-transform"
        >
          <Plus className="w-5 h-5" aria-hidden="true" />Aamdani
        </button>
        <button
          type="button"
          onClick={onOpenVoiceModal}
          className="rounded-2xl bg-cyan-500/10 border border-cyan-500/40 py-3 flex flex-col items-center gap-1 text-cyan-300 font-bold text-sm active:scale-95 transition-transform"
        >
          <Mic className="w-5 h-5" aria-hidden="true" />Bol kar
        </button>
      </div>
      <SmartQuickEntryBar onOpenVoiceModal={onOpenVoiceModal} />

      {/* Accounts */}
      {activeAccounts.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1" role="list" aria-label="Accounts">
          {activeAccounts.map(acc => {
            const balance = accountBalances.get(acc.id) ?? acc.openingBalance ?? 0;
            return (
              <button
                key={acc.id}
                role="listitem"
                type="button"
                onClick={() => onNavigateToSubTab('accounts')}
                className="shrink-0 text-left rounded-2xl bg-[#0B1D2C] border border-[rgba(70,150,180,0.2)] px-3 py-2 hover:border-[rgba(55,210,190,0.4)]"
              >
                <div className="text-[11px] text-[#A9BDCC] whitespace-nowrap">{acc.icon || '💳'} {acc.name}</div>
                <div className={`font-bold text-sm tabular-nums ${balance < 0 ? 'text-[#FF8296]' : 'text-[#F4F8FB]'}`}>
                  {balance < 0 ? '−' : ''}{formatAmount(Math.abs(balance))}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Alerts */}
      {alerts.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {alerts.map(a => (
            <button
              key={a.key}
              type="button"
              onClick={() => onNavigateToSubTab(a.tab)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold border text-left ${ALERT_TONE[a.tone]}`}
            >
              <a.icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {a.text}
            </button>
          ))}
        </div>
      )}

      {/* Where the money went */}
      <section className={`${financeCard} p-4`} aria-label="Paisa kahan gaya">
        <div className="flex justify-between items-center">
          <h3 className="font-bold text-[#F4F8FB]">Paisa kahan gaya?</h3>
          <button type="button" onClick={() => onNavigateToSubTab('reports')} className="text-xs font-bold text-[#18E6BE] flex items-center">
            Report <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        {categorySpending.length > 0 ? (
          <div className="mt-3 space-y-3">
            {categorySpending.map(cat => (
              <div key={cat.categoryId}>
                <div className="flex justify-between text-sm text-[#F4F8FB]">
                  <span className="truncate">{cat.icon} {cat.categoryName}</span>
                  <span className="font-bold tabular-nums shrink-0 ml-2">{formatAmount(cat.totalAmount)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-[#102638] mt-1" aria-hidden="true">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(3, (cat.totalAmount / topCategoryAmount) * 100)}%`, backgroundColor: cat.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-[#6F899B]">Is mahine abhi koi kharcha nahi likha.</p>
        )}
      </section>

      {/* Recent */}
      <section className={`${financeCard} p-4`} aria-label="Recent entries">
        <div className="flex justify-between items-center">
          <h3 className="font-bold text-[#F4F8FB]">Recent</h3>
          {monthTx.length > 0 && (
            <button type="button" onClick={() => onNavigateToSubTab('transactions')} className="text-xs font-bold text-[#18E6BE] flex items-center">
              All {monthTx.length} <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        {recentGroups.length > 0 ? (
          <DayGroupList groups={recentGroups} categories={categories} onSelect={onSelectTransactionToEdit} />
        ) : (
          <div className="py-6 text-center space-y-3">
            <p className="text-sm text-[#6F899B]">Is mahine ki koi entry nahi.</p>
            <button
              type="button"
              onClick={() => onOpenAddModal('expense')}
              className="px-4 py-2 bg-[#18E6BE] text-[#06131F] rounded-xl text-sm font-bold"
            >
              + Pehli entry likho
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
