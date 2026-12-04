import React from 'react';
import { FinanceCategory, FinanceTransaction } from '../../types';
import { formatCurrency } from '../../utils/formatters';
import { addDaysLocalDate, getTodayLocalDateStr } from '../../utils/dateTime';

/** Stable empty lists so `useLiveQuery(...) || EMPTY` does not change on every render. */
export const EMPTY_LIST: never[] = [];

export const financeCard =
  'bg-[#0B1D2C] rounded-3xl border border-[rgba(70,150,180,0.2)] shadow-[0_8px_24px_rgba(0,0,0,0.22)]';

/** Amount without the currency suffix, e.g. 15,700 */
export const formatAmount = (amount: number) => formatCurrency(amount).replace(/\s*PKR$/, '');

const SHORT_DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

const toLocalDate = (dateStr: string) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** "Aaj · 4 Dec", "Kal · 3 Dec", "Wed 2 Dec" */
export function dayLabel(dateStr: string, today = getTodayLocalDateStr()): string {
  const date = toLocalDate(dateStr);
  if (dateStr === today) return `Aaj · ${SHORT_DAY.format(date)}`;
  if (dateStr === addDaysLocalDate(today, -1)) return `Kal · ${SHORT_DAY.format(date)}`;
  return WEEKDAY.format(date);
}

export const shortDate = (dateStr: string) => SHORT_DAY.format(toLocalDate(dateStr));

export interface DayGroup {
  date: string;
  label: string;
  transactions: FinanceTransaction[];
  /** Income minus expenses for the day (transfers are ignored). */
  net: number;
}

/** Groups transactions (already sorted newest first) by date. */
export function groupByDay(transactions: FinanceTransaction[]): DayGroup[] {
  const today = getTodayLocalDateStr();
  const groups: DayGroup[] = [];
  const byDate = new Map<string, DayGroup>();
  for (const tx of transactions) {
    let group = byDate.get(tx.transactionDate);
    if (!group) {
      group = { date: tx.transactionDate, label: dayLabel(tx.transactionDate, today), transactions: [], net: 0 };
      byDate.set(tx.transactionDate, group);
      groups.push(group);
    }
    group.transactions.push(tx);
    if (tx.transactionType === 'income') group.net += tx.amount;
    else if (tx.transactionType === 'expense') group.net -= tx.amount;
  }
  return groups;
}

export const sortNewestFirst = (a: FinanceTransaction, b: FinanceTransaction) =>
  b.transactionDate.localeCompare(a.transactionDate) ||
  (b.createdAt || '').localeCompare(a.createdAt || '') ||
  b.id.localeCompare(a.id);

/** Finds the category's emoji by id, then by name, then by type. */
export function transactionIcon(tx: FinanceTransaction, categoriesById: Map<string, FinanceCategory>, categoriesByName?: Map<string, FinanceCategory>): string {
  if (tx.transactionType === 'transfer') return '🔁';
  const cat = (tx.categoryId ? categoriesById.get(tx.categoryId) : undefined) ||
    (tx.categoryName ? categoriesByName?.get(tx.categoryName.toLowerCase()) : undefined);
  if (cat?.icon) return cat.icon;
  return tx.transactionType === 'income' ? '💵' : '📦';
}

export function buildCategoryMaps(categories: FinanceCategory[]) {
  const byId = new Map<string, FinanceCategory>();
  const byName = new Map<string, FinanceCategory>();
  for (const c of categories) {
    byId.set(c.id, c);
    byName.set(c.name.toLowerCase(), c);
  }
  return { byId, byName };
}

interface TransactionRowProps {
  tx: FinanceTransaction;
  icon: string;
  onClick: () => void;
  actions?: React.ReactNode;
}

export const TransactionRow: React.FC<TransactionRowProps> = ({ tx, icon, onClick, actions }) => {
  const isIncome = tx.transactionType === 'income';
  const isTransfer = tx.transactionType === 'transfer';
  const title = tx.description?.trim() || tx.categoryName || (isTransfer ? 'Transfer' : isIncome ? 'Aamdani' : 'Kharcha');
  const subtitle = isTransfer
    ? `${tx.accountName || 'Account'} → ${tx.transferToAccountName || 'Account'}`
    : [tx.categoryName, tx.accountName].filter(Boolean).join(' · ');

  return (
    <div className="group flex items-center gap-3 py-2.5">
      <button
        type="button"
        onClick={onClick}
        className="flex flex-1 min-w-0 items-center gap-3 text-left rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#18E6BE]"
      >
        <span className="w-10 h-10 shrink-0 rounded-xl bg-[#102638] flex items-center justify-center text-lg" aria-hidden="true">
          {icon}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-sm text-[#F4F8FB] truncate">{title}</span>
          <span className="flex items-center gap-1.5 text-xs text-[#6F899B] truncate">
            <span className="truncate">{subtitle}</span>
            {tx.status === 'pending' && <span className="shrink-0 text-[#F7B733] font-bold">· Pending</span>}
            {tx.source === 'voice' && <span className="shrink-0" title="Voice entry">· 🎙️</span>}
          </span>
        </span>
        <span
          className={`shrink-0 font-bold text-sm tabular-nums ${
            isIncome ? 'text-[#14E6AA]' : isTransfer ? 'text-[#39AFFF]' : 'text-[#FF8296]'
          }`}
        >
          {isIncome ? '+' : isTransfer ? '' : '−'}
          {formatAmount(tx.amount)}
        </span>
      </button>
      {actions}
    </div>
  );
};

interface DayGroupListProps {
  groups: DayGroup[];
  categories: FinanceCategory[];
  onSelect: (tx: FinanceTransaction) => void;
  renderActions?: (tx: FinanceTransaction) => React.ReactNode;
  showDayTotal?: boolean;
}

export const DayGroupList: React.FC<DayGroupListProps> = ({ groups, categories, onSelect, renderActions, showDayTotal }) => {
  const { byId, byName } = React.useMemo(() => buildCategoryMaps(categories), [categories]);
  return (
    <div className="space-y-1">
      {groups.map(group => (
        <section key={group.date} aria-label={group.label}>
          <div className="flex justify-between items-center pt-2 text-[11px] font-bold uppercase tracking-wide text-[#6F899B]">
            <span>{group.label}</span>
            {showDayTotal && group.net !== 0 && (
              <span className={group.net > 0 ? 'text-[#14E6AA]' : ''}>
                {group.net > 0 ? '+' : '−'}{formatAmount(Math.abs(group.net))}
              </span>
            )}
          </div>
          <div className="divide-y divide-[#102638]">
            {group.transactions.map(tx => (
              <TransactionRow
                key={tx.id}
                tx={tx}
                icon={transactionIcon(tx, byId, byName)}
                onClick={() => onSelect(tx)}
                actions={renderActions?.(tx)}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};
