import React, { useState, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { Search, Copy, Trash2, SlidersHorizontal } from 'lucide-react';
import { FinanceTransaction, FinanceTransactionType } from '../../types';
import { DayGroupList, EMPTY_LIST, financeCard, formatAmount, groupByDay, sortNewestFirst } from './financeUi';

interface TransactionsViewProps {
  selectedMonth: string; // YYYY-MM
  onOpenVoiceModal: () => void;
  onOpenAddModal: (type?: FinanceTransactionType) => void;
  onSelectTransactionToEdit: (tx: FinanceTransaction) => void;
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  selectedMonth,
  onOpenAddModal,
  onSelectTransactionToEdit
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | FinanceTransactionType>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedAccount, setSelectedAccount] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('month');
  const [showFilters, setShowFilters] = useState(false);

  const accounts = useLiveQuery(() => db.finance_accounts.toArray()) || EMPTY_LIST;
  const categories = useLiveQuery(() => db.finance_categories.toArray()) || EMPTY_LIST;
  const allTransactions = useLiveQuery(() => db.finance_transactions.toArray()) || EMPTY_LIST;

  // Filter transactions
  const filteredTransactions = useMemo(() => {
    return allTransactions.filter(tx => {
      if (tx.status === 'cancelled') return false;

      // Month or Date filter
      if (dateFilter === 'month' && !tx.transactionDate.startsWith(selectedMonth)) {
        return false;
      } else if (dateFilter !== 'all' && dateFilter !== 'month' && tx.transactionDate !== dateFilter) {
        return false;
      }

      // Type filter
      if (typeFilter !== 'all' && tx.transactionType !== typeFilter) {
        return false;
      }

      // Category filter
      if (selectedCategory !== 'all' && tx.categoryId !== selectedCategory) {
        return false;
      }

      // Account filter
      if (selectedAccount !== 'all' && tx.accountId !== selectedAccount && tx.transferToAccountId !== selectedAccount) {
        return false;
      }

      // Search term
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchesDesc = tx.description.toLowerCase().includes(q);
        const matchesCat = tx.categoryName?.toLowerCase().includes(q);
        const matchesAcc = tx.accountName?.toLowerCase().includes(q);
        const matchesAmount = tx.amount.toString().includes(q);
        if (!matchesDesc && !matchesCat && !matchesAcc && !matchesAmount) {
          return false;
        }
      }

      return true;
    }).sort(sortNewestFirst);
  }, [allTransactions, selectedMonth, dateFilter, typeFilter, selectedCategory, selectedAccount, searchTerm]);

  const groupedTransactions = useMemo(() => groupByDay(filteredTransactions), [filteredTransactions]);

  const typeCounts = useMemo(() => {
    const counts = { all: 0, expense: 0, income: 0, transfer: 0 };
    allTransactions.forEach(tx => {
      if (tx.status === 'cancelled') return;
      if (dateFilter === 'month' && !tx.transactionDate.startsWith(selectedMonth)) return;
      counts.all += 1;
      counts[tx.transactionType] += 1;
    });
    return counts;
  }, [allTransactions, dateFilter, selectedMonth]);

  const handleDelete = async (txId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('Yeh entry delete karni hai?')) {
      await db.finance_transactions.delete(txId);
    }
  };

  const handleDuplicate = async (tx: FinanceTransaction, e: React.MouseEvent) => {
    e.stopPropagation();
    const now = new Date().toISOString();
    const copy: FinanceTransaction = {
      ...tx,
      id: `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      transactionDate: now.split('T')[0],
      source: 'manual',
      createdAt: now,
      updatedAt: now
    };
    await db.finance_transactions.add(copy);
  };

  const totalFilteredIncome = filteredTransactions
    .filter(t => t.transactionType === 'income')
    .reduce((sum, t) => sum + t.amount, 0);

  const totalFilteredExpense = filteredTransactions
    .filter(t => t.transactionType === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);

  const hasExtraFilters = selectedCategory !== 'all' || selectedAccount !== 'all' || dateFilter !== 'month';
  const typePills: { id: 'all' | FinanceTransactionType; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'expense', label: 'Kharcha' },
    { id: 'income', label: 'Aamdani' },
    { id: 'transfer', label: 'Transfer' }
  ];

  return (
    <div className="space-y-3 pb-6">
      {/* Search + filters */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#6F899B] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            aria-label="Search entries"
            placeholder="Search: chai, 500, HBL…"
            className="w-full pl-10 pr-3 py-2.5 bg-[#091A28] border border-[rgba(70,150,180,0.25)] rounded-2xl text-sm text-[#F4F8FB] placeholder-[#6F899B] focus:outline-none focus:border-[#18E6BE]"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowFilters(v => !v)}
          aria-expanded={showFilters}
          className={`px-3 rounded-2xl border text-xs font-bold flex items-center gap-1.5 ${
            hasExtraFilters || showFilters
              ? 'bg-[rgba(24,230,190,0.12)] text-[#18E6BE] border-[rgba(24,230,190,0.32)]'
              : 'bg-[#0B1D2C] text-[#A9BDCC] border-[rgba(70,150,180,0.25)]'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          Filter{hasExtraFilters ? ' •' : ''}
        </button>
      </div>

      {showFilters && (
        <div className={`${financeCard} p-3 grid grid-cols-2 gap-2 text-xs`}>
          <label className="block">
            <span className="text-[10px] font-bold text-[#6F899B] uppercase">Category</span>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full mt-0.5 px-2.5 py-2 bg-[#091A28] border border-[rgba(70,150,180,0.2)] rounded-xl font-bold text-[#F4F8FB]"
            >
              <option value="all">All categories</option>
              {categories.map(c => (
                <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-[#6F899B] uppercase">Account</span>
            <select
              value={selectedAccount}
              onChange={(e) => setSelectedAccount(e.target.value)}
              className="w-full mt-0.5 px-2.5 py-2 bg-[#091A28] border border-[rgba(70,150,180,0.2)] rounded-xl font-bold text-[#F4F8FB]"
            >
              <option value="all">All accounts</option>
              {accounts.map(a => (
                <option key={a.id} value={a.id}>{a.icon || '💳'} {a.name}</option>
              ))}
            </select>
          </label>
          <label className="block col-span-2">
            <span className="text-[10px] font-bold text-[#6F899B] uppercase">Time</span>
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="w-full mt-0.5 px-2.5 py-2 bg-[#091A28] border border-[rgba(70,150,180,0.2)] rounded-xl font-bold text-[#F4F8FB]"
            >
              <option value="month">Selected month</option>
              <option value="all">All time</option>
            </select>
          </label>
          {hasExtraFilters && (
            <button
              type="button"
              onClick={() => { setSelectedCategory('all'); setSelectedAccount('all'); setDateFilter('month'); }}
              className="col-span-2 py-2 rounded-xl text-[#18E6BE] font-bold"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* Type pills */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1" role="group" aria-label="Entry type">
        {typePills.map(pill => {
          const active = typeFilter === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => setTypeFilter(pill.id)}
              aria-pressed={active}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold border ${
                active
                  ? 'bg-[#18E6BE] text-[#06131F] border-[#18E6BE]'
                  : 'bg-[#0B1D2C] text-[#F4F8FB] border-[rgba(70,150,180,0.25)]'
              }`}
            >
              {pill.label} <span className={active ? '' : 'text-[#6F899B]'}>{typeCounts[pill.id]}</span>
            </button>
          );
        })}
      </div>

      {/* Totals */}
      <div className="flex justify-between text-xs rounded-xl bg-[#0B1D2C] border border-[rgba(70,150,180,0.15)] px-3 py-2 font-bold">
        <span className="text-[#14E6AA]">Aaya {formatAmount(totalFilteredIncome)}</span>
        <span className="text-[#6F899B] font-semibold">{filteredTransactions.length} entries</span>
        <span className="text-[#FF8296]">Gaya {formatAmount(totalFilteredExpense)}</span>
      </div>

      {/* List */}
      {groupedTransactions.length > 0 ? (
        <div className={`${financeCard} px-4 py-2`}>
          <DayGroupList
            groups={groupedTransactions}
            categories={categories}
            onSelect={onSelectTransactionToEdit}
            showDayTotal
            renderActions={(tx) => (
              <>
                {tx.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() => db.finance_transactions.update(tx.id, { status: 'completed', updatedAt: new Date().toISOString() })}
                    className="px-2.5 py-1.5 rounded-lg bg-[rgba(24,230,190,0.12)] text-[#18E6BE] border border-[rgba(24,230,190,0.3)] text-[11px] font-bold shrink-0"
                    title="Mark as done"
                  >
                    ✓ Done
                  </button>
                )}
                <div className="hidden sm:flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={(e) => handleDuplicate(tx, e)}
                    className="p-1.5 rounded-lg text-[#6F899B] hover:text-[#F4F8FB] hover:bg-[#122B3E]"
                    title="Copy to today"
                    aria-label="Copy to today"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleDelete(tx.id, e)}
                    className="p-1.5 rounded-lg text-[#6F899B] hover:text-[#FF627B] hover:bg-[rgba(255,98,123,0.1)]"
                    title="Delete"
                    aria-label="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            )}
          />
        </div>
      ) : (
        <div className={`${financeCard} p-10 text-center space-y-3`}>
          <div className="text-3xl" aria-hidden="true">🔍</div>
          <p className="text-sm text-[#A9BDCC]">
            {searchTerm || typeFilter !== 'all' || hasExtraFilters ? 'Is search/filter se koi entry nahi mili.' : 'Is mahine ki koi entry nahi.'}
          </p>
          <button
            type="button"
            onClick={() => onOpenAddModal('expense')}
            className="px-4 py-2 bg-[#18E6BE] text-[#06131F] rounded-xl text-sm font-bold"
          >
            + Entry likho
          </button>
        </div>
      )}
    </div>
  );
};
