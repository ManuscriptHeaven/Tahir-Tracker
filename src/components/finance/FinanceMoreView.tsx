import React, { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Wallet, Flame, Target, Repeat, Tag, ArrowRightLeft, ChevronRight } from 'lucide-react';
import { db } from '../../db/db';
import { calculateAccountBalances, getBudgetAdherence } from '../../services/financeService';
import { EMPTY_LIST, financeCard, formatAmount, shortDate } from './financeUi';
import type { FinanceSubTab } from './FinanceTracker';

interface FinanceMoreViewProps {
  selectedMonth: string;
  onNavigate: (tab: FinanceSubTab) => void;
  onOpenTransfer: () => void;
}

export const FinanceMoreView: React.FC<FinanceMoreViewProps> = ({ selectedMonth, onNavigate, onOpenTransfer }) => {
  const accounts = useLiveQuery(() => db.finance_accounts.toArray()) || EMPTY_LIST;
  const categories = useLiveQuery(() => db.finance_categories.toArray()) || EMPTY_LIST;
  const transactions = useLiveQuery(() => db.finance_transactions.toArray()) || EMPTY_LIST;
  const budgets = useLiveQuery(() => db.finance_budgets.toArray()) || EMPTY_LIST;
  const goals = useLiveQuery(() => db.finance_goals.toArray()) || EMPTY_LIST;
  const recurring = useLiveQuery(() => db.finance_recurring_transactions.toArray()) || EMPTY_LIST;

  const info = useMemo(() => {
    const active = accounts.filter(a => a.isActive);
    const balances = calculateAccountBalances(accounts, transactions);
    const total = active.reduce((sum, a) => sum + (balances.get(a.id) ?? 0), 0);
    const budgetItems = getBudgetAdherence(budgets, transactions, categories, selectedMonth);
    const nearLimit = budgetItems.filter(b => b.status === 'critical' || b.status === 'exceeded').length;
    const openGoals = goals.filter(g => g.status === 'in_progress');
    const nextRule = recurring
      .filter(r => r.isActive)
      .sort((a, b) => a.nextRunDate.localeCompare(b.nextRunDate))[0];
    return { active, total, budgetItems, nearLimit, openGoals, nextRule };
  }, [accounts, transactions, budgets, categories, goals, recurring, selectedMonth]);

  const goalPercent = (current: number, target: number) =>
    target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;

  const tiles: { icon: typeof Wallet; label: string; detail: string; color: string; onClick: () => void }[] = [
    {
      icon: Wallet,
      label: 'Accounts',
      detail: `${info.active.length} · ${formatAmount(info.total)} PKR`,
      color: 'text-cyan-300',
      onClick: () => onNavigate('accounts')
    },
    {
      icon: Flame,
      label: 'Budgets',
      detail: info.budgetItems.length === 0
        ? 'Koi budget nahi'
        : info.nearLimit > 0 ? `${info.nearLimit} limit ke qareeb` : `${info.budgetItems.length} theek chal rahe`,
      color: info.nearLimit > 0 ? 'text-rose-300' : 'text-orange-300',
      onClick: () => onNavigate('budgets')
    },
    {
      icon: Target,
      label: 'Goals',
      detail: info.openGoals.length > 0
        ? `${info.openGoals[0].name} ${goalPercent(info.openGoals[0].currentAmount, info.openGoals[0].targetAmount)}%`
        : 'Bachat ka goal banayein',
      color: 'text-teal-300',
      onClick: () => onNavigate('goals')
    },
    {
      icon: Repeat,
      label: 'Recurring',
      detail: info.nextRule ? `Next: ${info.nextRule.title} ${shortDate(info.nextRule.nextRunDate)}` : 'Har mahine wale bills',
      color: 'text-amber-300',
      onClick: () => onNavigate('recurring')
    },
    {
      icon: Tag,
      label: 'Categories',
      detail: `${categories.filter(c => c.isActive).length} categories`,
      color: 'text-violet-300',
      onClick: () => onNavigate('categories')
    },
    {
      icon: ArrowRightLeft,
      label: 'Transfer',
      detail: 'Bank → Cash, JazzCash…',
      color: 'text-sky-300',
      onClick: onOpenTransfer
    }
  ];

  return (
    <div className="space-y-4 pb-6">
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {tiles.map(t => (
          <button
            key={t.label}
            type="button"
            onClick={t.onClick}
            className={`${financeCard} rounded-2xl p-4 text-left space-y-2 hover:border-[rgba(55,210,190,0.4)] active:scale-[0.98] transition-transform`}
          >
            <t.icon className={`w-6 h-6 ${t.color}`} aria-hidden="true" />
            <div className="font-bold text-[#F4F8FB]">{t.label}</div>
            <div className="text-xs text-[#A9BDCC] leading-snug">{t.detail}</div>
          </button>
        ))}
      </div>

      {info.openGoals.slice(0, 2).map(goal => {
        const pct = goalPercent(goal.currentAmount, goal.targetAmount);
        return (
          <button
            key={goal.id}
            type="button"
            onClick={() => onNavigate('goals')}
            className={`${financeCard} w-full rounded-2xl p-4 text-left border-teal-500/30`}
          >
            <div className="flex justify-between items-center">
              <span className="font-bold text-[#F4F8FB]">{goal.icon || '🎯'} {goal.name}</span>
              <span className="text-[#14E6AA] font-bold text-sm flex items-center">
                {pct}% <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>
            <div className="h-2 rounded-full bg-[#102638] mt-2" aria-hidden="true">
              <div className="h-full rounded-full bg-teal-400" style={{ width: `${pct}%` }} />
            </div>
            <div className="flex justify-between text-xs text-[#A9BDCC] mt-1">
              <span>{formatAmount(goal.currentAmount)}</span>
              <span>Target {formatAmount(goal.targetAmount)}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
};
