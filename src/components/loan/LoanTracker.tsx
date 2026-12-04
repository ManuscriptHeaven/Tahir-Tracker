import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { LoanTransaction, LoanPayment } from '../../types';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { getTodayLocalDateStr, addDaysLocalDate, addMonthsLocalDate } from '../../utils/dateTime';
import {
  buildLoanPersonSummaries,
  calculateLoanTotals,
  getLoanBalance,
  getLoanPaid,
  getLoanProgressPercent,
  getLoanDueStatus,
  getLoanStatusAfterPayments,
  validateLoanPayment,
  validateLoanPrincipal,
  toWhatsAppNumber,
  buildLoanWhatsAppMessage,
  personKey,
  allocatePaymentAcrossLoans,
  getRecentPeople,
  LoanPersonSummary,
  LoanDueStatus
} from '../../utils/loanCalculations';
import {
  HandCoins,
  CheckCircle2,
  Phone,
  FileText,
  Trash2,
  ArrowUpRight,
  ArrowDownLeft,
  X,
  Search,
  AlertTriangle,
  CalendarClock,
  Pencil,
  MessageCircle,
  ChevronRight,
  Plus,
  ChevronDown
} from 'lucide-react';
import { PageHeader } from '../ui/PageHeader';
import { EmptyState } from '../ui/EmptyState';

export type LoanEntryRequest = { kind: 'new_loan' | 'payment'; nonce: number };

interface LoanTrackerProps {
  onOpenReport?: () => void;
  /** Set by the bottom + button to open a form straight away. */
  entryRequest?: LoanEntryRequest | null;
  onEntryHandled?: () => void;
}

type LoanFilter = 'all' | 'owes_you' | 'you_owe' | 'overdue' | 'settled';

const TYPE_TEXT = {
  given: {
    short: 'Udhaar diya',
    long: 'I gave (Udhaar diya)',
    hint: 'They owe you',
    pay: 'Received back',
    payVerb: 'Record money received',
    settle: 'Mark fully received'
  },
  taken: {
    short: 'Udhaar liya',
    long: 'I borrowed (Udhaar liya)',
    hint: 'You owe them',
    pay: 'Paid back',
    payVerb: 'Record money paid back',
    settle: 'Mark fully paid'
  }
} as const;

const dueChipClass = (status: LoanDueStatus) => {
  switch (status.kind) {
    case 'overdue':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
    case 'due_today':
    case 'due_soon':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
    case 'upcoming':
      return 'bg-[#102638] text-cyan-300 border-cyan-500/30';
    case 'settled':
      return 'bg-teal-500/15 text-teal-300 border-teal-500/40';
    default:
      return 'bg-[#102638] text-slate-400 border-slate-700';
  }
};

const DueChip: React.FC<{ status: LoanDueStatus; dueDate?: string | null }> = ({ status, dueDate }) => {
  if (status.kind === 'no_due') return null;
  const showDate = dueDate && status.kind !== 'settled';
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold whitespace-nowrap ${dueChipClass(status)}`}>
      {status.kind === 'overdue' ? <AlertTriangle className="w-3 h-3" /> : status.kind === 'settled' ? <CheckCircle2 className="w-3 h-3" /> : <CalendarClock className="w-3 h-3" />}
      {status.label}
      {showDate && <span className="font-medium opacity-80">· {formatDate(dueDate!, 'short')}</span>}
    </span>
  );
};

const ProgressBar: React.FC<{ percent: number; tone: 'teal' | 'rose' }> = ({ percent, tone }) => (
  <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
    <div
      className={`h-full rounded-full ${tone === 'teal' ? 'bg-teal-400' : 'bg-rose-400'}`}
      style={{ width: `${Math.max(percent, percent > 0 ? 4 : 0)}%` }}
    />
  </div>
);

/** Bottom sheet on phones, centred dialog on larger screens. */
const Sheet: React.FC<{ title: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }> = ({ title, onClose, children, footer }) => (
  <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm" onClick={onClose}>
    <div
      className="bg-[#0B1D2C] w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-cyan-500/30 shadow-2xl max-h-[92vh] flex flex-col"
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
    >
      <div className="flex items-center justify-between gap-3 px-4 sm:px-5 pt-4 pb-3 border-b border-slate-800">
        <div className="min-w-0 flex-1">{title}</div>
        <button onClick={onClose} className="p-2 -mr-1 text-slate-400 hover:text-slate-200 rounded-xl hover:bg-[#102638]" aria-label="Close">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4">{children}</div>
      {footer && (
        <div className="px-4 sm:px-5 pt-3 border-t border-slate-800" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 0.75rem)' }}>
          {footer}
        </div>
      )}
    </div>
  </div>
);

const inputClass = 'w-full px-3 py-2.5 bg-[#071724] border border-slate-700 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400';

const openWhatsApp = (group: LoanPersonSummary) => {
  const number = toWhatsAppNumber(group.personPhone);
  const text = encodeURIComponent(buildLoanWhatsAppMessage(group));
  window.open(number ? `https://wa.me/${number}?text=${text}` : `https://wa.me/?text=${text}`, '_blank', 'noopener');
};

export const LoanTracker: React.FC<LoanTrackerProps> = ({ onOpenReport, entryRequest, onEntryHandled }) => {
  const liveLoans = useLiveQuery(() => db.loans.orderBy('date').reverse().toArray());
  const loans = liveLoans || [];
  const today = getTodayLocalDateStr();

  const [filter, setFilter] = useState<LoanFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [ledgerKey, setLedgerKey] = useState<string | null>(null);

  // Loan form (add or edit)
  const [loanFormOpen, setLoanFormOpen] = useState(false);
  const [editingLoan, setEditingLoan] = useState<LoanTransaction | null>(null);
  const [personNameInput, setPersonNameInput] = useState('');
  const [existingPersonSelect, setExistingPersonSelect] = useState<string>('__new__');
  const [personPhone, setPersonPhone] = useState('');
  const [loanType, setLoanType] = useState<'given' | 'taken'>('given');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [loanFormError, setLoanFormError] = useState<string | null>(null);
  const [showLoanDetails, setShowLoanDetails] = useState(false);

  // Payment form (add or edit)
  const [paymentLoan, setPaymentLoan] = useState<LoanTransaction | null>(null);
  const [editingPayment, setEditingPayment] = useState<LoanPayment | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(today);
  const [paymentNote, setPaymentNote] = useState('');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  // Quick payment against a person's open loans (oldest first)
  const [quickPay, setQuickPay] = useState<{ personName: string; type: 'given' | 'taken'; room: number } | null>(null);
  const [payPickerOpen, setPayPickerOpen] = useState(false);

  const people = useMemo(() => buildLoanPersonSummaries(loans, today), [loans, today]);
  const totals = useMemo(() => calculateLoanTotals(loans, today), [loans, today]);
  const existingPeople = useMemo(() => people.map(p => p.personName).sort((a, b) => a.localeCompare(b)), [people]);
  const recentPeople = useMemo(() => getRecentPeople(loans, 8), [loans]);

  const counts = {
    all: people.length,
    owes_you: people.filter(g => g.netBalance > 0).length,
    you_owe: people.filter(g => g.netBalance < 0).length,
    overdue: people.filter(g => g.overdueCount > 0).length,
    settled: people.filter(g => g.netBalance === 0).length
  };

  const filteredPeople = people.filter((group) => {
    if (filter === 'owes_you' && group.netBalance <= 0) return false;
    if (filter === 'you_owe' && group.netBalance >= 0) return false;
    if (filter === 'overdue' && group.overdueCount === 0) return false;
    if (filter === 'settled' && group.netBalance !== 0) return false;
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const matchPerson = group.personName.toLowerCase().includes(q) || (group.personPhone || '').includes(q);
      const matchNotes = group.transactions.some(t => (t.notes || '').toLowerCase().includes(q));
      return matchPerson || matchNotes;
    }
    return true;
  });

  const activePerson = ledgerKey ? people.find(p => p.key === ledgerKey) || null : null;

  // ---------- Loan form ----------
  const openNewLoan = (personName?: string, type: 'given' | 'taken' = 'given') => {
    setEditingLoan(null);
    setExistingPersonSelect(personName || '__new__');
    setPersonNameInput('');
    const known = personName ? people.find(p => p.key === personKey(personName)) : null;
    setPersonPhone(known?.personPhone || '');
    setLoanType(type);
    setAmount('');
    setDate(today);
    setDueDate('');
    setNotes('');
    setLoanFormError(null);
    setShowLoanDetails(false);
    setLoanFormOpen(true);
  };

  const openEditLoan = (loan: LoanTransaction) => {
    setEditingLoan(loan);
    setExistingPersonSelect('__new__');
    setPersonNameInput(loan.personName);
    setPersonPhone(loan.personPhone || '');
    setLoanType(loan.type);
    setAmount(String(loan.principalAmount));
    setDate(loan.date);
    setDueDate(loan.dueDate || '');
    setNotes(loan.notes || '');
    setLoanFormError(null);
    setShowLoanDetails(true);
    setLoanFormOpen(true);
  };

  const handleSaveLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = (existingPersonSelect === '__new__' ? personNameInput : existingPersonSelect).trim();
    const principal = parseFloat(amount);
    if (!finalName) {
      setLoanFormError('Pick a person or type a new name.');
      return;
    }
    const alreadyPaid = editingLoan ? getLoanPaid(editingLoan) : 0;
    const principalError = validateLoanPrincipal(principal, alreadyPaid);
    if (principalError) {
      setLoanFormError(principalError);
      return;
    }
    const loanDate = date || today;
    if (dueDate && dueDate < loanDate) {
      setLoanFormError('Return date can\'t be before the loan date.');
      return;
    }

    if (editingLoan) {
      await db.loans.update(editingLoan.id, {
        personName: finalName,
        personPhone: personPhone.trim() || undefined,
        type: loanType,
        principalAmount: principal,
        date: loanDate,
        dueDate: dueDate || undefined,
        notes: notes.trim() || undefined,
        status: getLoanStatusAfterPayments(principal, alreadyPaid)
      });
      // Keep the open ledger pointed at the (possibly renamed) person.
      if (ledgerKey) setLedgerKey(personKey(finalName));
    } else {
      const newLoan: LoanTransaction = {
        id: `loan_${Date.now()}`,
        personName: finalName,
        personPhone: personPhone.trim() || undefined,
        type: loanType,
        principalAmount: principal,
        date: loanDate,
        dueDate: dueDate || undefined,
        notes: notes.trim() || undefined,
        status: 'active',
        payments: [],
        createdAt: new Date().toISOString()
      };
      await db.loans.add(newLoan);
    }

    // Save a new phone number on the person's other entries too.
    const phone = personPhone.trim();
    if (phone) {
      const others = loans.filter(l => personKey(l.personName) === personKey(finalName) && !l.personPhone);
      await Promise.all(others.map(l => db.loans.update(l.id, { personPhone: phone })));
    }

    setLoanFormOpen(false);
    setEditingLoan(null);
  };

  const handleDeleteLoan = async (loan: LoanTransaction) => {
    if (!confirm(`Delete this ${formatCurrency(loan.principalAmount)} entry for ${loan.personName}? Its payments will be deleted too.`)) return;
    await db.loans.delete(loan.id);
  };

  const setDueFromLoanDate = (option: 'none' | '1w' | '2w' | '1m' | '3m') => {
    const base = date || today;
    if (option === 'none') setDueDate('');
    if (option === '1w') setDueDate(addDaysLocalDate(base, 7));
    if (option === '2w') setDueDate(addDaysLocalDate(base, 14));
    if (option === '1m') setDueDate(addMonthsLocalDate(base, 1));
    if (option === '3m') setDueDate(addMonthsLocalDate(base, 3));
  };

  // ---------- Payment form ----------
  const openPayment = (loan: LoanTransaction, payment?: LoanPayment) => {
    setPaymentLoan(loan);
    setEditingPayment(payment || null);
    setPaymentAmount(payment ? String(payment.amount) : String(getLoanBalance(loan)));
    setPaymentDate(payment ? payment.date : today);
    setPaymentNote(payment?.note || '');
    setPaymentError(null);
  };

  const closePayment = () => {
    setPaymentLoan(null);
    setEditingPayment(null);
    setQuickPay(null);
  };

  const openQuickPay = (group: LoanPersonSummary, type: 'given' | 'taken') => {
    const room = type === 'given' ? group.totalGivenRemaining : group.totalTakenRemaining;
    if (room <= 0) return;
    setPaymentLoan(null);
    setEditingPayment(null);
    setQuickPay({ personName: group.personName, type, room });
    setPaymentAmount('');
    setPaymentDate(today);
    setPaymentNote('');
    setPaymentError(null);
    setPayPickerOpen(false);
  };

  // Open a form when asked from the bottom + button (once the loans have loaded).
  useEffect(() => {
    if (!entryRequest || liveLoans === undefined) return;
    if (entryRequest.kind === 'new_loan') openNewLoan();
    else setPayPickerOpen(true);
    onEntryHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryRequest?.nonce, liveLoans === undefined]);

  const paymentRoom = quickPay
    ? quickPay.room
    : paymentLoan
    ? getLoanBalance(paymentLoan) + (editingPayment ? editingPayment.amount : 0)
    : 0;

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const pAmt = parseFloat(paymentAmount);
    const error = validateLoanPayment(pAmt, paymentRoom);
    if (error) {
      setPaymentError(error);
      return;
    }
    if (quickPay) {
      const fresh = await db.loans.toArray();
      const parts = allocatePaymentAcrossLoans(fresh, quickPay.personName, quickPay.type, pAmt);
      const stamp = Date.now();
      for (const [i, part] of parts.entries()) {
        const loan = fresh.find(l => l.id === part.loanId)!;
        const payments = [...(loan.payments || []), {
          id: `pay_${stamp}_${i}`,
          amount: part.amount,
          date: paymentDate || today,
          note: paymentNote.trim() || undefined,
          createdAt: new Date().toISOString()
        }];
        await db.loans.update(loan.id, { payments, status: getLoanStatusAfterPayments(loan.principalAmount, getLoanPaid({ payments })) });
      }
      closePayment();
      return;
    }
    if (!paymentLoan) return;
    const fresh = await db.loans.get(paymentLoan.id);
    if (!fresh) return closePayment();

    const entry: LoanPayment = {
      id: editingPayment ? editingPayment.id : `pay_${Date.now()}`,
      amount: pAmt,
      date: paymentDate || today,
      note: paymentNote.trim() || undefined,
      createdAt: editingPayment ? editingPayment.createdAt : new Date().toISOString()
    };
    const payments = editingPayment
      ? (fresh.payments || []).map(p => (p.id === editingPayment.id ? entry : p))
      : [...(fresh.payments || []), entry];
    const paid = getLoanPaid({ payments });
    await db.loans.update(fresh.id, { payments, status: getLoanStatusAfterPayments(fresh.principalAmount, paid) });
    closePayment();
  };

  const handleSettleInFull = async (loan: LoanTransaction) => {
    const balance = getLoanBalance(loan);
    if (balance <= 0) return;
    const verb = loan.type === 'given' ? 'received' : 'paid back';
    if (!confirm(`Mark the remaining ${formatCurrency(balance)} as ${verb} today?`)) return;
    const payments = [...(loan.payments || []), {
      id: `pay_${Date.now()}`,
      amount: balance,
      date: today,
      note: 'Settled in full',
      createdAt: new Date().toISOString()
    }];
    await db.loans.update(loan.id, { payments, status: 'completed' });
  };

  const handleDeletePayment = async (loanId: string, paymentId: string) => {
    if (!confirm('Delete this payment?')) return;
    const loan = await db.loans.get(loanId);
    if (!loan) return;
    const payments = (loan.payments || []).filter(p => p.id !== paymentId);
    await db.loans.update(loanId, { payments, status: getLoanStatusAfterPayments(loan.principalAmount, getLoanPaid({ payments })) });
  };

  // ---------- Render ----------
  const filterTabs: { id: LoanFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'owes_you', label: 'Owe you' },
    { id: 'you_owe', label: 'You owe' },
    { id: 'overdue', label: 'Overdue' },
    { id: 'settled', label: 'Settled' }
  ];

  const dueSoonTotal = totals.dueSoonReceivable + totals.dueSoonPayable;

  return (
    <div className="space-y-4 sm:space-y-6 pb-16">
      <PageHeader
        icon={HandCoins}
        title="Loans (Udhaar)"
        subtitle="Money you gave and money you borrowed, person by person."
        primaryAction={{ label: '+ New loan', onClick: () => openNewLoan() }}
        secondaryAction={onOpenReport ? { label: 'Loan report', icon: FileText, onClick: onOpenReport } : undefined}
      />

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => setFilter('owes_you')}
          className="text-left bg-[#0B1D2C] rounded-2xl p-3.5 sm:p-4 border border-teal-500/30 hover:border-teal-400/60 transition-colors"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-teal-300">
            <ArrowUpRight className="w-3.5 h-3.5" /> They owe you
          </div>
          <div className="text-lg sm:text-2xl font-extrabold text-slate-50 mt-1">{formatCurrency(totals.givenOutstanding)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Gave {formatCurrency(totals.givenTotal)} in total</div>
        </button>
        <button
          onClick={() => setFilter('you_owe')}
          className="text-left bg-[#0B1D2C] rounded-2xl p-3.5 sm:p-4 border border-rose-500/30 hover:border-rose-400/60 transition-colors"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-300">
            <ArrowDownLeft className="w-3.5 h-3.5" /> You owe
          </div>
          <div className="text-lg sm:text-2xl font-extrabold text-slate-50 mt-1">{formatCurrency(totals.takenOutstanding)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Borrowed {formatCurrency(totals.takenTotal)} in total</div>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`px-3 py-1.5 rounded-xl border font-semibold ${totals.net > 0 ? 'border-teal-500/30 text-teal-300 bg-teal-500/10' : totals.net < 0 ? 'border-rose-500/30 text-rose-300 bg-rose-500/10' : 'border-slate-700 text-slate-300 bg-[#0B1D2C]'}`}>
          Net: {totals.net === 0 ? 'all square' : `${totals.net > 0 ? '+' : '−'}${formatCurrency(Math.abs(totals.net))}`}
        </span>
        {totals.overduePeople > 0 && (
          <button
            onClick={() => setFilter('overdue')}
            className="px-3 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-300 font-semibold inline-flex items-center gap-1.5"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            {formatCurrency(totals.overdueReceivable + totals.overduePayable)} overdue · {totals.overduePeople} {totals.overduePeople === 1 ? 'person' : 'people'}
          </button>
        )}
        {dueSoonTotal > 0 && (
          <span className="px-3 py-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 font-semibold inline-flex items-center gap-1.5">
            <CalendarClock className="w-3.5 h-3.5" />
            {formatCurrency(dueSoonTotal)} due this week
          </span>
        )}
      </div>

      {/* Filters & search */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto -mx-1 px-1 pb-1">
          {filterTabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all border ${
                filter === tab.id
                  ? 'bg-[#18E6BE] text-slate-950 font-bold border-[#18E6BE]'
                  : 'bg-[#102638] text-slate-300 hover:text-white border-slate-700/60'
              }`}
            >
              {tab.label} <span className="opacity-70">{counts[tab.id]}</span>
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search name, phone or note"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full sm:w-80 pl-9 pr-3 py-2 bg-[#0B1D2C] border border-slate-700 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
          />
        </div>
      </div>

      {/* People */}
      {filteredPeople.length === 0 ? (
        <EmptyState
          icon={HandCoins}
          title={people.length === 0 ? 'No loans yet' : 'Nobody matches'}
          description={people.length === 0 ? 'Add money you gave or borrowed to start tracking who owes what.' : 'Try a different filter or search.'}
          action={people.length === 0 ? { label: '+ New loan', onClick: () => openNewLoan() } : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
          {filteredPeople.map(group => {
            const owesYou = group.netBalance > 0;
            const youOwe = group.netBalance < 0;
            const givenPct = group.totalGiven > 0 ? Math.round((group.totalGivenReceived / group.totalGiven) * 100) : 0;
            const takenPct = group.totalTaken > 0 ? Math.round((group.totalTakenRepaid / group.totalTaken) * 100) : 0;
            return (
              <div
                key={group.key}
                className={`bg-[#0B1D2C] rounded-2xl border shadow-sm transition-all ${group.overdueCount > 0 ? 'border-rose-500/40' : 'border-slate-700/50 hover:border-cyan-500/40'}`}
              >
                <button onClick={() => setLedgerKey(group.key)} className="w-full text-left p-4 pb-3">
                  <div className="flex items-start gap-3">
                    <div className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center font-bold text-sm border ${
                      owesYou ? 'bg-teal-500/20 text-teal-300 border-teal-500/40' : youOwe ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : 'bg-[#102638] text-slate-300 border-slate-700'
                    }`}>
                      {group.personName.substring(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-bold text-slate-100 text-base truncate">{group.personName}</h3>
                        <ChevronRight className="w-4 h-4 text-slate-500 shrink-0 mt-1" />
                      </div>
                      <div className={`text-lg font-extrabold leading-tight ${owesYou ? 'text-teal-300' : youOwe ? 'text-rose-300' : 'text-slate-300'}`}>
                        {owesYou ? `Owes you ${formatCurrency(group.netBalance)}` : youOwe ? `You owe ${formatCurrency(Math.abs(group.netBalance))}` : 'Settled'}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {group.dueStatus.kind !== 'settled' && (
                          <DueChip status={group.dueStatus} dueDate={group.dueStatus.kind === 'overdue' ? null : group.nextDueDate} />
                        )}
                        {group.personPhone && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <Phone className="w-3 h-3 text-cyan-400" />{group.personPhone}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {(group.totalGiven > 0 || group.totalTaken > 0) && group.netBalance !== 0 && (
                    <div className="mt-3 space-y-2">
                      {group.totalGivenRemaining > 0 && (
                        <div>
                          <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                            <span>Got back {formatCurrency(group.totalGivenReceived)} of {formatCurrency(group.totalGiven)}</span>
                            <span>{givenPct}%</span>
                          </div>
                          <ProgressBar percent={givenPct} tone="teal" />
                        </div>
                      )}
                      {group.totalTakenRemaining > 0 && (
                        <div>
                          <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                            <span>Paid back {formatCurrency(group.totalTakenRepaid)} of {formatCurrency(group.totalTaken)}</span>
                            <span>{takenPct}%</span>
                          </div>
                          <ProgressBar percent={takenPct} tone="rose" />
                        </div>
                      )}
                    </div>
                  )}
                </button>

                <div className="flex items-center gap-1.5 px-4 pb-3.5 pt-1 flex-wrap">
                  {group.totalGivenRemaining > 0 && (
                    <button
                      onClick={() => openQuickPay(group, 'given')}
                      className="px-2.5 py-1.5 rounded-xl bg-[#18E6BE] hover:bg-[#23F2CB] text-slate-950 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" /> Received
                    </button>
                  )}
                  {group.totalTakenRemaining > 0 && (
                    <button
                      onClick={() => openQuickPay(group, 'taken')}
                      className="px-2.5 py-1.5 rounded-xl bg-rose-400 hover:bg-rose-300 text-slate-950 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" /> Paid
                    </button>
                  )}
                  <button
                    onClick={() => openNewLoan(group.personName, 'given')}
                    className="px-2.5 py-1.5 rounded-xl bg-teal-950/50 hover:bg-teal-900/60 text-teal-300 text-[11px] font-bold border border-teal-500/30"
                  >
                    + Gave
                  </button>
                  <button
                    onClick={() => openNewLoan(group.personName, 'taken')}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 text-[11px] font-bold border border-rose-500/30"
                  >
                    + Borrowed
                  </button>
                  {group.netBalance !== 0 && (
                    <button
                      onClick={() => openWhatsApp(group)}
                      className="ml-auto px-2.5 py-1.5 rounded-xl bg-[#102638] hover:bg-[#16344d] text-emerald-300 text-[11px] font-bold border border-emerald-500/30 inline-flex items-center gap-1"
                      title={owesYou ? 'Send a WhatsApp reminder' : 'Send the balance on WhatsApp'}
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> {owesYou ? 'Remind' : ''}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Person ledger */}
      {activePerson && (
        <Sheet
          onClose={() => setLedgerKey(null)}
          title={
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 shrink-0 rounded-xl bg-[#102638] text-cyan-400 border border-cyan-500/30 font-bold flex items-center justify-center">
                {activePerson.personName.substring(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-slate-100 text-lg leading-tight truncate">{activePerson.personName}</h3>
                <p className={`text-sm font-bold ${activePerson.netBalance > 0 ? 'text-teal-300' : activePerson.netBalance < 0 ? 'text-rose-300' : 'text-slate-400'}`}>
                  {activePerson.netBalance > 0
                    ? `Owes you ${formatCurrency(activePerson.netBalance)}`
                    : activePerson.netBalance < 0
                    ? `You owe ${formatCurrency(Math.abs(activePerson.netBalance))}`
                    : 'All settled'}
                </p>
              </div>
            </div>
          }
          footer={
            <div className="grid grid-cols-3 gap-2 pb-1">
              <button onClick={() => openNewLoan(activePerson.personName, 'given')} className="py-2.5 rounded-xl bg-teal-950/60 text-teal-300 text-xs font-bold border border-teal-500/30">+ Gave</button>
              <button onClick={() => openNewLoan(activePerson.personName, 'taken')} className="py-2.5 rounded-xl bg-rose-950/60 text-rose-300 text-xs font-bold border border-rose-500/30">+ Borrowed</button>
              <button onClick={() => openWhatsApp(activePerson)} className="py-2.5 rounded-xl bg-[#102638] text-emerald-300 text-xs font-bold border border-emerald-500/30 inline-flex items-center justify-center gap-1">
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
              </button>
            </div>
          }
        >
          <div className="grid grid-cols-2 gap-2 mb-4 text-center">
            <div className="bg-[#071724] rounded-xl p-2.5 border border-slate-800">
              <div className="text-[10px] text-slate-400 font-semibold uppercase">They owe you</div>
              <div className="font-bold text-teal-300 text-sm mt-0.5">{formatCurrency(activePerson.totalGivenRemaining)}</div>
              <div className="text-[10px] text-slate-500">of {formatCurrency(activePerson.totalGiven)} given</div>
            </div>
            <div className="bg-[#071724] rounded-xl p-2.5 border border-slate-800">
              <div className="text-[10px] text-slate-400 font-semibold uppercase">You owe them</div>
              <div className="font-bold text-rose-300 text-sm mt-0.5">{formatCurrency(activePerson.totalTakenRemaining)}</div>
              <div className="text-[10px] text-slate-500">of {formatCurrency(activePerson.totalTaken)} borrowed</div>
            </div>
          </div>

          <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">
            Entries ({activePerson.transactions.length})
          </h4>
          <div className="space-y-3">
            {activePerson.transactions.map(tx => {
              const balance = getLoanBalance(tx);
              const paid = getLoanPaid(tx);
              const status = getLoanDueStatus(tx, today);
              const text = TYPE_TEXT[tx.type];
              const payments = [...(tx.payments || [])].sort((a, b) => b.date.localeCompare(a.date));
              return (
                <div key={tx.id} className={`p-3.5 bg-[#071724] rounded-xl border space-y-2.5 ${status.kind === 'overdue' ? 'border-rose-500/40' : 'border-slate-800'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md border ${tx.type === 'given' ? 'bg-teal-500/20 text-teal-300 border-teal-500/40' : 'bg-rose-500/20 text-rose-300 border-rose-500/40'}`}>
                          {text.short}
                        </span>
                        <span className="text-sm font-bold text-slate-100">{formatCurrency(tx.principalAmount)}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        {formatDate(tx.date, 'medium')}{tx.dueDate ? ` · return by ${formatDate(tx.dueDate, 'medium')}` : ''}
                      </div>
                      {tx.notes && <div className="text-xs text-slate-300 mt-0.5 break-words">"{tx.notes}"</div>}
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button onClick={() => openEditLoan(tx)} className="p-1.5 text-slate-400 hover:text-cyan-300 rounded-lg hover:bg-[#102638]" aria-label="Edit entry">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => handleDeleteLoan(tx)} className="p-1.5 text-slate-500 hover:text-rose-400 rounded-lg hover:bg-[#102638]" aria-label="Delete entry">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-slate-400">{text.pay} {formatCurrency(paid)}</span>
                      <span className={balance > 0 ? 'font-bold text-slate-100' : 'font-bold text-teal-300'}>
                        {balance > 0 ? `${formatCurrency(balance)} left` : 'Fully settled'}
                      </span>
                    </div>
                    <ProgressBar percent={getLoanProgressPercent(tx)} tone={tx.type === 'given' ? 'teal' : 'rose'} />
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <DueChip status={status} dueDate={status.kind === 'settled' ? null : tx.dueDate} />
                    {balance > 0 && (
                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          onClick={() => handleSettleInFull(tx)}
                          className="px-2.5 py-1.5 bg-[#102638] text-slate-200 font-semibold text-[11px] rounded-lg border border-slate-700"
                        >
                          {text.settle}
                        </button>
                        <button
                          onClick={() => openPayment(tx)}
                          className="px-2.5 py-1.5 bg-[#18E6BE] hover:bg-[#23F2CB] text-slate-950 font-bold text-[11px] rounded-lg inline-flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" /> {text.pay}
                        </button>
                      </div>
                    )}
                  </div>

                  {payments.length > 0 && (
                    <div className="pt-2 border-t border-slate-800 space-y-1">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">{tx.type === 'given' ? 'Money received' : 'Money paid back'}</div>
                      {payments.map(p => (
                        <div key={p.id} className="flex items-center gap-2 text-[11px] bg-[#0B1D2C] pl-2.5 pr-1 py-1 rounded-lg border border-slate-800">
                          <span className="font-bold text-slate-200">{formatCurrency(p.amount)}</span>
                          <span className="text-slate-400 truncate flex-1">{formatDate(p.date, 'short')}{p.note ? ` · ${p.note}` : ''}</span>
                          <button onClick={() => openPayment(tx, p)} className="p-1 text-slate-500 hover:text-cyan-300" aria-label="Edit payment">
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button onClick={() => handleDeletePayment(tx.id, p.id)} className="p-1 text-slate-500 hover:text-rose-400" aria-label="Delete payment">
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Sheet>
      )}

      {/* Add / edit loan */}
      {loanFormOpen && (
        <Sheet
          onClose={() => setLoanFormOpen(false)}
          title={
            <h3 className="font-bold text-slate-100 text-lg flex items-center gap-2">
              <HandCoins className="w-5 h-5 text-[#18E6BE]" />
              {editingLoan ? 'Edit loan' : 'New loan'}
            </h3>
          }
        >
          <form id="loan-form" onSubmit={handleSaveLoan} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {(['given', 'taken'] as const).map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setLoanType(t)}
                  className={`py-2.5 px-2 rounded-xl border text-center transition-all ${
                    loanType === t
                      ? t === 'given' ? 'bg-teal-500/20 border-teal-400 text-teal-200' : 'bg-rose-500/20 border-rose-400 text-rose-200'
                      : 'bg-[#071724] border-slate-700 text-slate-400'
                  }`}
                >
                  <div className="text-sm font-bold">{TYPE_TEXT[t].long}</div>
                  <div className="text-[11px] opacity-80">{TYPE_TEXT[t].hint}</div>
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Amount (PKR)</label>
              <input
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                value={amount}
                onChange={(e) => { setAmount(e.target.value); setLoanFormError(null); }}
                placeholder="e.g. 50000"
                className={`${inputClass} text-xl font-bold`}
                autoFocus={!editingLoan}
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Person</label>
              {editingLoan ? (
                <input
                  type="text"
                  value={personNameInput}
                  onChange={(e) => setPersonNameInput(e.target.value)}
                  className={inputClass}
                />
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from(new Set([
                      ...(existingPersonSelect !== '__new__' ? [existingPersonSelect] : []),
                      ...recentPeople
                    ])).map(name => {
                      const selected = existingPersonSelect !== '__new__' && personKey(existingPersonSelect) === personKey(name);
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => {
                            setExistingPersonSelect(name);
                            const known = people.find(p => p.key === personKey(name));
                            setPersonPhone(known?.personPhone || '');
                            setLoanFormError(null);
                          }}
                          className={`px-3 py-2 rounded-xl text-sm font-semibold border transition-colors ${
                            selected ? 'bg-[#18E6BE] text-slate-950 border-[#18E6BE]' : 'bg-[#071724] text-slate-200 border-slate-700'
                          }`}
                        >
                          {name}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => { setExistingPersonSelect('__new__'); setPersonPhone(''); }}
                      className={`px-3 py-2 rounded-xl text-sm font-semibold border ${
                        existingPersonSelect === '__new__' ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400' : 'bg-[#071724] text-cyan-300 border-dashed border-cyan-500/50'
                      }`}
                    >
                      + New person
                    </button>
                  </div>
                  {existingPersonSelect === '__new__' && (
                    <input
                      type="text"
                      value={personNameInput}
                      onChange={(e) => { setPersonNameInput(e.target.value); setLoanFormError(null); }}
                      placeholder="Name, e.g. Saleem bhai"
                      className={`${inputClass} mt-2`}
                    />
                  )}
                  {existingPeople.length > recentPeople.length && (
                    <select
                      value=""
                      onChange={(e) => {
                        if (!e.target.value) return;
                        setExistingPersonSelect(e.target.value);
                        const known = people.find(p => p.key === personKey(e.target.value));
                        setPersonPhone(known?.personPhone || '');
                      }}
                      className={`${inputClass} mt-2 text-xs`}
                    >
                      <option value="">Someone else…</option>
                      {existingPeople.map(name => <option key={name} value={name}>{name}</option>)}
                    </select>
                  )}
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowLoanDetails(v => !v)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#071724] border border-slate-800 text-xs font-semibold text-slate-300"
            >
              <span>
                More details
                <span className="text-slate-500 font-normal">
                  {' '}· {date === today ? 'today' : formatDate(date, 'short')}{dueDate ? `, return by ${formatDate(dueDate, 'short')}` : ''}{notes ? ', note' : ''}
                </span>
              </span>
              <ChevronDown className={`w-4 h-4 transition-transform ${showLoanDetails ? 'rotate-180' : ''}`} />
            </button>

            {showLoanDetails && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Date</label>
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Return by</label>
                    <input type="date" value={dueDate} min={date} onChange={(e) => setDueDate(e.target.value)} className={inputClass} />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 -mt-2">
                  {([['1w', '1 week'], ['2w', '2 weeks'], ['1m', '1 month'], ['3m', '3 months'], ['none', 'No date']] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDueFromLoanDate(key)}
                      className="px-2.5 py-1 rounded-lg bg-[#102638] text-slate-300 text-[11px] font-semibold border border-slate-700 hover:border-cyan-500/40"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Phone <span className="text-slate-500">(for WhatsApp reminders)</span></label>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={personPhone}
                    onChange={(e) => setPersonPhone(e.target.value)}
                    placeholder="e.g. 0300-1234567"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Note</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. for shop rent, cash"
                    className={inputClass}
                  />
                </div>
              </div>
            )}

            {editingLoan && getLoanPaid(editingLoan) > 0 && (
              <p className="text-[11px] text-slate-400">{formatCurrency(getLoanPaid(editingLoan))} has already been paid on this loan.</p>
            )}
            {loanFormError && <p className="text-xs font-semibold text-rose-300">{loanFormError}</p>}

            <div className="flex gap-2 pt-1" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
              <button type="button" onClick={() => setLoanFormOpen(false)} className="flex-1 py-3 bg-[#102638] text-slate-200 font-semibold rounded-xl text-sm border border-slate-700">
                Cancel
              </button>
              <button type="submit" className="flex-[2] py-3 bg-[#18E6BE] hover:bg-[#23F2CB] text-slate-950 font-bold rounded-xl text-sm">
                {editingLoan ? 'Save changes' : 'Save loan'}
              </button>
            </div>
          </form>
        </Sheet>
      )}

      {/* Add / edit payment */}
      {(paymentLoan || quickPay) && (
        <Sheet
          onClose={closePayment}
          title={
            quickPay ? (
              <div>
                <h3 className="font-bold text-slate-100 text-lg">{TYPE_TEXT[quickPay.type].payVerb}</h3>
                <p className="text-xs text-slate-400">
                  {quickPay.personName} · {formatCurrency(quickPay.room)} {quickPay.type === 'given' ? 'they still owe you' : 'you still owe'}
                </p>
              </div>
            ) : paymentLoan && (
              <div>
                <h3 className="font-bold text-slate-100 text-lg">
                  {editingPayment ? 'Edit payment' : TYPE_TEXT[paymentLoan.type].payVerb}
                </h3>
                <p className="text-xs text-slate-400">
                  {paymentLoan.personName} · {formatCurrency(getLoanBalance(paymentLoan))} left of {formatCurrency(paymentLoan.principalAmount)}
                </p>
              </div>
            )
          }
        >
          <form onSubmit={handleSavePayment} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Amount (PKR)</label>
              <input
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                value={paymentAmount}
                onChange={(e) => { setPaymentAmount(e.target.value); setPaymentError(null); }}
                className={`${inputClass} text-lg font-bold`}
                autoFocus
                required
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {[
                  { label: 'Full', value: paymentRoom },
                  { label: 'Half', value: Math.round(paymentRoom / 2) },
                  ...[1000, 5000, 10000].filter(v => v < paymentRoom).map(v => ({ label: formatCurrency(v), value: v }))
                ].map(chip => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => { setPaymentAmount(String(chip.value)); setPaymentError(null); }}
                    className="px-2.5 py-1 rounded-lg bg-[#102638] text-slate-300 text-[11px] font-semibold border border-slate-700 hover:border-cyan-500/40"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Date</label>
              <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Note <span className="text-slate-500">(optional)</span></label>
              <input
                type="text"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                placeholder="e.g. JazzCash, cash in hand"
                className={inputClass}
              />
            </div>
            {paymentError && <p className="text-xs font-semibold text-rose-300">{paymentError}</p>}
            <div className="flex gap-2 pt-1" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
              <button type="button" onClick={closePayment} className="flex-1 py-3 bg-[#102638] text-slate-200 font-semibold rounded-xl text-sm border border-slate-700">
                Cancel
              </button>
              <button type="submit" className="flex-[2] py-3 bg-[#18E6BE] hover:bg-[#23F2CB] text-slate-950 font-bold rounded-xl text-sm">
                Save
              </button>
            </div>
          </form>
        </Sheet>
      )}

      {/* Pick who paid (from the bottom + button) */}
      {payPickerOpen && (
        <Sheet onClose={() => setPayPickerOpen(false)} title={<h3 className="font-bold text-slate-100 text-lg">Who paid?</h3>}>
          {people.every(g => g.totalGivenRemaining <= 0 && g.totalTakenRemaining <= 0) ? (
            <p className="text-sm text-slate-400 py-4 text-center">No open loans. Everything is settled.</p>
          ) : (
            <div className="space-y-2">
              {people.flatMap(g => [
                g.totalGivenRemaining > 0 && (
                  <button key={`${g.key}_given`} onClick={() => openQuickPay(g, 'given')} className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-[#071724] border border-teal-500/30 text-left">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-100 truncate">{g.personName}</div>
                      <div className="text-[11px] text-teal-300">gave money back to you</div>
                    </div>
                    <span className="text-sm font-bold text-teal-300 whitespace-nowrap">{formatCurrency(g.totalGivenRemaining)}</span>
                  </button>
                ),
                g.totalTakenRemaining > 0 && (
                  <button key={`${g.key}_taken`} onClick={() => openQuickPay(g, 'taken')} className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-[#071724] border border-rose-500/30 text-left">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-100 truncate">{g.personName}</div>
                      <div className="text-[11px] text-rose-300">you paid them back</div>
                    </div>
                    <span className="text-sm font-bold text-rose-300 whitespace-nowrap">{formatCurrency(g.totalTakenRemaining)}</span>
                  </button>
                )
              ].filter(Boolean))}
            </div>
          )}
        </Sheet>
      )}
    </div>
  );
};
