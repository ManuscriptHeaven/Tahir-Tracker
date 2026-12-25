import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { LoanTransaction, LoanPayment } from '../../types';
import { formatCurrency } from '../../utils/formatters';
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
  LoanLedgerEntry,
  LoanPersonSummary
} from '../../utils/loanCalculations';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, ChevronDown, FileText, HandCoins, Search, Undo2, X } from 'lucide-react';
import { EmptyState } from '../ui/EmptyState';
import { EMPTY_LIST, financeCard, formatAmount } from '../finance/financeUi';
import { LoanPersonView } from './LoanPersonView';
import {
  AmountInput,
  balanceColor,
  balanceWord,
  chipClass,
  dueColor,
  dueText,
  FieldLabel,
  inputClass,
  LOAN_TEXT,
  loanDate,
  paidBackPercent,
  PersonAvatar,
  primaryButton,
  Sheet
} from './loanUi';

export type LoanEntryRequest = { kind: 'new_loan' | 'payment'; nonce: number };

interface LoanTrackerProps {
  onOpenReport?: () => void;
  /** Set by the bottom + button to open a form straight away. */
  entryRequest?: LoanEntryRequest | null;
  onEntryHandled?: () => void;
}

/** Below this many people the whole list fits on a screen, so search would only be clutter. */
const SEARCH_FROM = 6;

const openWhatsApp = (group: LoanPersonSummary) => {
  const number = toWhatsAppNumber(group.personPhone);
  const text = encodeURIComponent(buildLoanWhatsAppMessage(group));
  window.open(number ? `https://wa.me/${number}?text=${text}` : `https://wa.me/?text=${text}`, '_blank', 'noopener');
};

const peopleCount = (count: number) => (count === 1 ? '1 banda' : `${count} log`);

const PersonRow: React.FC<{ group: LoanPersonSummary; selected: boolean; onClick: () => void }> = ({ group, selected, onClick }) => {
  const net = group.netBalance;
  const due = dueText(group.dueStatus);
  const [paid, total] = net < 0 ? [group.totalTakenRepaid, group.totalTaken] : [group.totalGivenReceived, group.totalGiven];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-[#102638]/50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#18E6BE] ${selected ? 'lg:bg-[#102638]' : ''}`}
    >
      <PersonAvatar name={group.personName} net={net} percent={paidBackPercent(group)} />
      <span className="flex-1 min-w-0">
        <span className="block font-semibold text-[15px] text-[#F4F8FB] truncate">{group.personName}</span>
        <span className="block text-xs text-[#A9BDCC] truncate mt-0.5">
          {due
            ? <span className={`font-semibold ${dueColor(group.dueStatus)}`}>{due}</span>
            : net === 0 ? `Aakhri entry ${loanDate(group.lastActivityDate)}` : paid > 0 ? `${formatAmount(paid)} wapas, kul ${formatAmount(total)}` : loanDate(group.lastActivityDate)}
        </span>
      </span>
      <span className={`shrink-0 font-bold text-base tabular-nums ${balanceColor(net)}`}>
        {net === 0 ? 'Barabar' : formatAmount(Math.abs(net))}
      </span>
    </button>
  );
};

export const LoanTracker: React.FC<LoanTrackerProps> = ({ onOpenReport, entryRequest, onEntryHandled }) => {
  const liveLoans = useLiveQuery(() => db.loans.orderBy('date').reverse().toArray());
  const loans = liveLoans || EMPTY_LIST;
  const today = getTodayLocalDateStr();

  const [filter, setFilter] = useState<'all' | 'overdue'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [ledgerKey, setLedgerKey] = useState<string | null>(null);
  const [openLoanId, setOpenLoanId] = useState<string | null>(null);
  const [showSettled, setShowSettled] = useState(false);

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

  const query = searchQuery.trim().toLowerCase();
  const visiblePeople = people.filter((group) => {
    if (filter === 'overdue' && group.overdueCount === 0) return false;
    if (!query) return true;
    return group.personName.toLowerCase().includes(query) ||
      (group.personPhone || '').includes(query) ||
      group.transactions.some(t => (t.notes || '').toLowerCase().includes(query));
  });
  const owesYou = visiblePeople.filter(g => g.netBalance > 0);
  const youOwe = visiblePeople.filter(g => g.netBalance < 0);
  const settled = visiblePeople.filter(g => g.netBalance === 0);

  const activePerson = ledgerKey ? people.find(p => p.key === ledgerKey) || null : null;
  // Large screens always show a khata next to the list.
  const shownPerson = activePerson || visiblePeople[0] || null;
  const openLoan = openLoanId ? loans.find(l => l.id === openLoanId) || null : null;

  // ---------- Person page ----------
  const isPersonPage = () => window.matchMedia('(max-width: 1023px)').matches;

  const openPerson = (key: string) => {
    if (isPersonPage()) {
      // Lets the phone's back button return to the list instead of leaving the app.
      if (!ledgerKey) window.history.pushState({ loanPerson: true }, '');
      window.scrollTo({ top: 0 });
    }
    setLedgerKey(key);
  };

  const closePerson = () => {
    if (window.history.state?.loanPerson) window.history.back();
    else setLedgerKey(null);
  };

  useEffect(() => {
    const handleBack = () => {
      setLedgerKey(null);
      setOpenLoanId(null);
      setLoanFormOpen(false);
      closePayment();
    };
    window.addEventListener('popstate', handleBack);
    return () => window.removeEventListener('popstate', handleBack);
  }, []);

  const openEntry = (entry: LoanLedgerEntry) => {
    if (entry.payment) openPayment(entry.loan, entry.payment);
    else setOpenLoanId(entry.loan.id);
  };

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
    if (!confirm(`${loan.personName} ki ${formatCurrency(loan.principalAmount)} wali entry delete karein? Is ki wapsi ki entries bhi delete ho jayengi.`)) return;
    await db.loans.delete(loan.id);
  };

  const loanBaseDate = date || today;
  const dueOptions = [
    { label: 'Tay nahi', value: '' },
    { label: '1 hafta', value: addDaysLocalDate(loanBaseDate, 7) },
    { label: '2 hafte', value: addDaysLocalDate(loanBaseDate, 14) },
    { label: '1 mahina', value: addMonthsLocalDate(loanBaseDate, 1) },
    { label: '3 mahine', value: addMonthsLocalDate(loanBaseDate, 3) }
  ];

  const pickPerson = (name: string) => {
    setExistingPersonSelect(name);
    setPersonPhone(people.find(p => p.key === personKey(name))?.personPhone || '');
    setLoanFormError(null);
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
    if (!confirm(`Baqi ${formatCurrency(balance)} aaj ${loan.type === 'given' ? 'wapas mil gaye' : 'wapas kar diye'}?`)) return;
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
    if (!confirm('Ye wapsi delete karein?')) return;
    const loan = await db.loans.get(loanId);
    if (!loan) return;
    const payments = (loan.payments || []).filter(p => p.id !== paymentId);
    await db.loans.update(loanId, { payments, status: getLoanStatusAfterPayments(loan.principalAmount, getLoanPaid({ payments })) });
    closePayment();
  };

  // ---------- Render ----------
  const renderSection = (title: string, group: LoanPersonSummary[]) => group.length > 0 && (
    <section aria-label={title}>
      <div className="flex items-baseline justify-between px-1 mb-2">
        <h3 className="font-bold text-[#F4F8FB]">{title}</h3>
        <span className="text-xs text-[#A9BDCC]">{peopleCount(group.length)}</span>
      </div>
      <div className={`${financeCard} overflow-hidden divide-y divide-[#102638]`}>
        {group.map(g => (
          <PersonRow key={g.key} group={g} selected={shownPerson?.key === g.key} onClick={() => openPerson(g.key)} />
        ))}
      </div>
    </section>
  );

  const overdueTotal = totals.overdueReceivable + totals.overduePayable;
  const dueSoonTotal = totals.dueSoonReceivable + totals.dueSoonPayable;
  const bothSides = totals.givenOutstanding + totals.takenOutstanding;
  const settledOpen = showSettled || query !== '' || (owesYou.length === 0 && youOwe.length === 0);
  const formPeople = Array.from(new Set([
    ...(existingPersonSelect !== '__new__' ? [existingPersonSelect] : []),
    ...recentPeople
  ]));
  const openLoanBalance = openLoan ? getLoanBalance(openLoan) : 0;
  const openLoanDue = openLoan ? getLoanDueStatus(openLoan, today) : null;

  if (liveLoans === undefined) return <div className="min-h-[60vh]" aria-busy="true" />;

  return (
    <div className="pb-6 lg:grid lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] lg:gap-6 lg:items-start">
      {/* Overview and people */}
      <div className={`space-y-5 ${activePerson ? 'hidden lg:block' : ''}`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-2xl font-extrabold text-[#F4F8FB]">Udhaar khata</h2>
          {onOpenReport && (
            <button type="button" onClick={onOpenReport} className="min-h-[44px] px-3 -mr-3 text-sm font-semibold text-[#18E6BE] inline-flex items-center gap-1.5">
              <FileText className="w-4 h-4" /> Report
            </button>
          )}
        </div>

        {people.length === 0 ? (
          <EmptyState
            icon={HandCoins}
            title="Khata abhi khali hai"
            description="Jo paisa aap ne diya ya liya hai, yahan likhein. App yaad rakhegi kis se kitna lena hai aur kis ko dena hai."
            action={{ label: 'Pehli entry likhein', onClick: () => openNewLoan() }}
          />
        ) : (
          <>
            <section aria-label="Kul hisaab">
              <div className="text-sm text-[#A9BDCC]">
                {totals.net > 0 ? 'Kul mila kar aap ne lena hai' : totals.net < 0 ? 'Kul mila kar aap ne dena hai' : 'Kul hisaab barabar hai'}
              </div>
              <div className={`text-[40px] leading-tight font-extrabold tabular-nums ${balanceColor(totals.net)}`}>
                {formatAmount(Math.abs(totals.net))} <span className="text-lg font-bold text-[#A9BDCC]">PKR</span>
              </div>
              {bothSides > 0 && (
                <div className="flex gap-1 h-2.5 mt-3" aria-hidden="true">
                  {totals.givenOutstanding > 0 && <div className="bg-[#14E6AA] rounded-full min-w-[10px]" style={{ flexGrow: totals.givenOutstanding / bothSides, flexBasis: 0 }} />}
                  {totals.takenOutstanding > 0 && <div className="bg-[#FF8296] rounded-full min-w-[10px]" style={{ flexGrow: totals.takenOutstanding / bothSides, flexBasis: 0 }} />}
                </div>
              )}
              <div className="flex justify-between gap-4 mt-2.5 text-sm text-[#A9BDCC]">
                <span>Lena <span className="font-bold text-[#F4F8FB] tabular-nums">{formatAmount(totals.givenOutstanding)}</span></span>
                <span>Dena <span className="font-bold text-[#F4F8FB] tabular-nums">{formatAmount(totals.takenOutstanding)}</span></span>
              </div>
            </section>

            <div className="grid grid-cols-3 gap-2">
              {([
                { label: LOAN_TEXT.given.title, icon: ArrowUpRight, color: 'text-[#14E6AA]', onClick: () => openNewLoan(undefined, 'given') },
                { label: LOAN_TEXT.taken.title, icon: ArrowDownLeft, color: 'text-[#FF8296]', onClick: () => openNewLoan(undefined, 'taken') },
                { label: 'Wapsi', icon: Undo2, color: 'text-[#39AFFF]', onClick: () => setPayPickerOpen(true) }
              ]).map(({ label, icon: Icon, color, onClick }) => (
                <button key={label} type="button" onClick={onClick} className="min-h-[72px] rounded-2xl bg-[#102638] hover:bg-[#16344d] flex flex-col items-center justify-center gap-1.5 text-[13px] font-semibold text-[#F4F8FB]">
                  <Icon className={`w-5 h-5 ${color}`} aria-hidden="true" />{label}
                </button>
              ))}
            </div>

            {(overdueTotal > 0 || dueSoonTotal > 0) && (
              <div className="space-y-2">
                {overdueTotal > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilter(f => (f === 'overdue' ? 'all' : 'overdue'))}
                    aria-pressed={filter === 'overdue'}
                    className={`w-full min-h-[44px] px-4 py-2 rounded-2xl flex items-center gap-2.5 text-sm text-left text-[#FFB3C0] ${filter === 'overdue' ? 'bg-[#FF627B]/25' : 'bg-[#FF627B]/10'}`}
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="flex-1"><b className="tabular-nums">{formatAmount(overdueTotal)}</b> late, {peopleCount(totals.overduePeople)}</span>
                    {filter === 'overdue' ? <X className="w-4 h-4" aria-label="Sab dikhayein" /> : <span className="font-semibold">Dekhein</span>}
                  </button>
                )}
                {dueSoonTotal > 0 && filter === 'all' && (
                  <p className="px-1 text-sm text-[#F7B733]"><b className="tabular-nums">{formatAmount(dueSoonTotal)}</b> ki wapsi 7 din ke andar</p>
                )}
              </div>
            )}

            {people.length >= SEARCH_FROM && (
              <div className="relative">
                <Search className="w-4 h-4 text-[#6F899B] absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="search"
                  placeholder="Naam, number ya note"
                  aria-label="Khate mein dhoondein"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={`${inputClass} pl-10`}
                />
              </div>
            )}

            {visiblePeople.length === 0 && <p className="text-sm text-[#A9BDCC] text-center py-6">Is naam ka koi khata nahi mila.</p>}
            {renderSection('Lena hai', owesYou)}
            {renderSection('Dena hai', youOwe)}
            {settled.length > 0 && (settledOpen ? renderSection('Barabar', settled) : (
              <button type="button" onClick={() => setShowSettled(true)} className="w-full min-h-[44px] flex items-center justify-between px-1 text-sm font-semibold text-[#A9BDCC]">
                <span>Barabar ho gaye ({settled.length})</span>
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              </button>
            ))}
          </>
        )}
      </div>

      {/* One person's khata: its own page on phones, right side on large screens */}
      {shownPerson && (
        <div className={activePerson ? '' : 'hidden lg:block'}>
          <LoanPersonView
            person={shownPerson}
            today={today}
            onBack={closePerson}
            onAddLoan={(type) => openNewLoan(shownPerson.personName, type)}
            onAddPayment={(type) => openQuickPay(shownPerson, type)}
            onOpenEntry={openEntry}
            onWhatsApp={() => openWhatsApp(shownPerson)}
          />
        </div>
      )}

      {/* One loan */}
      {openLoan && openLoanDue && (
        <Sheet
          title={`${LOAN_TEXT[openLoan.type].title}: ${formatCurrency(openLoan.principalAmount)}`}
          subtitle={`${openLoan.personName}, ${loanDate(openLoan.date)}`}
          onClose={() => setOpenLoanId(null)}
          footer={
            <div className="space-y-2">
              {openLoanBalance > 0 && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => handleSettleInFull(openLoan)} className="flex-1 min-h-[48px] rounded-2xl bg-[#102638] text-[#F4F8FB] font-semibold text-sm">
                    {LOAN_TEXT[openLoan.type].settle}
                  </button>
                  <button type="button" onClick={() => openPayment(openLoan)} className={`${primaryButton} flex-1`}>
                    {LOAN_TEXT[openLoan.type].paid}
                  </button>
                </div>
              )}
              <div className="flex gap-2">
                <button type="button" onClick={() => openEditLoan(openLoan)} className="flex-1 min-h-[44px] rounded-2xl text-sm font-semibold text-[#A9BDCC] hover:bg-[#102638]">Edit</button>
                <button type="button" onClick={() => handleDeleteLoan(openLoan)} className="flex-1 min-h-[44px] rounded-2xl text-sm font-semibold text-[#FF8296] hover:bg-[#102638]">Delete</button>
              </div>
            </div>
          }
        >
          <div className="flex justify-between text-sm mb-2">
            <span className="text-[#A9BDCC]">{LOAN_TEXT[openLoan.type].paid} <b className="text-[#F4F8FB] tabular-nums">{formatAmount(getLoanPaid(openLoan))}</b></span>
            <span className="text-[#A9BDCC]">Baqi <b className="text-[#F4F8FB] tabular-nums">{formatAmount(openLoanBalance)}</b></span>
          </div>
          <div className="h-2.5 rounded-full bg-[#102638] overflow-hidden" aria-hidden="true">
            <div className={`h-full rounded-full ${openLoan.type === 'given' ? 'bg-[#14E6AA]' : 'bg-[#FF8296]'}`} style={{ width: `${getLoanProgressPercent(openLoan)}%` }} />
          </div>
          <dl className="mt-4 text-sm divide-y divide-[#102638]">
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-[#A9BDCC]">Wapsi ki tareekh</dt>
              <dd className="text-[#F4F8FB] font-semibold text-right">
                {openLoan.dueDate ? loanDate(openLoan.dueDate) : 'Tay nahi'}
                {dueText(openLoanDue) && <span className={`block text-xs ${dueColor(openLoanDue)}`}>{dueText(openLoanDue)}</span>}
              </dd>
            </div>
            {openLoan.notes && (
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[#A9BDCC]">Note</dt>
                <dd className="text-[#F4F8FB] text-right break-words min-w-0">{openLoan.notes}</dd>
              </div>
            )}
          </dl>
        </Sheet>
      )}

      {/* Add / edit loan */}
      {loanFormOpen && (
        <Sheet
          title={editingLoan ? 'Entry badlein' : 'Nayi entry'}
          onClose={() => setLoanFormOpen(false)}
          footer={
            <>
              {loanFormError && <p role="alert" className="text-sm font-semibold text-[#FF8296] mb-2">{loanFormError}</p>}
              <button type="submit" form="loan-form" className={primaryButton}>{editingLoan ? 'Save changes' : 'Save'}</button>
            </>
          }
        >
          <form id="loan-form" onSubmit={handleSaveLoan} noValidate className="space-y-5">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#071724]">
              {(['given', 'taken'] as const).map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setLoanType(t)}
                  aria-pressed={loanType === t}
                  className={`min-h-[52px] rounded-xl ${loanType === t ? (t === 'given' ? 'bg-[#14E6AA] text-[#06131F]' : 'bg-[#FF8296] text-[#06131F]') : 'text-[#A9BDCC]'}`}
                >
                  <span className="block text-sm font-bold">{LOAN_TEXT[t].title}</span>
                  <span className="block text-[11px]">{LOAN_TEXT[t].hint}</span>
                </button>
              ))}
            </div>

            <div>
              <AmountInput value={amount} onChange={(v) => { setAmount(v); setLoanFormError(null); }} autoFocus={!editingLoan} />
              <div className="flex gap-2 mt-3 overflow-x-auto no-scrollbar -mx-5 px-5">
                {[500, 1000, 5000, 10000].map(step => (
                  <button key={step} type="button" onClick={() => { setAmount(String((parseFloat(amount) || 0) + step)); setLoanFormError(null); }} className={chipClass(false)}>
                    +{formatAmount(step)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="loan-person">{loanType === 'given' ? 'Kis ko diya?' : 'Kis se liya?'}</FieldLabel>
              {editingLoan ? (
                <input id="loan-person" type="text" value={personNameInput} onChange={(e) => setPersonNameInput(e.target.value)} className={inputClass} />
              ) : (
                <>
                  {formPeople.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-2">
                      {formPeople.map(name => (
                        <button key={name} type="button" onClick={() => pickPerson(name)} className={chipClass(existingPersonSelect !== '__new__' && personKey(existingPersonSelect) === personKey(name))}>
                          {name}
                        </button>
                      ))}
                      <button type="button" onClick={() => { setExistingPersonSelect('__new__'); setPersonPhone(''); }} className={chipClass(existingPersonSelect === '__new__')}>
                        + Naya banda
                      </button>
                    </div>
                  )}
                  {existingPersonSelect === '__new__' && (
                    <input
                      id="loan-person"
                      type="text"
                      value={personNameInput}
                      onChange={(e) => { setPersonNameInput(e.target.value); setLoanFormError(null); }}
                      placeholder="Naam likhein, jaise Saleem bhai"
                      className={inputClass}
                    />
                  )}
                  {existingPeople.length > recentPeople.length && (
                    <select value="" aria-label="Baqi log" onChange={(e) => e.target.value && pickPerson(e.target.value)} className={`${inputClass} mt-2`}>
                      <option value="">Baqi log…</option>
                      {existingPeople.map(name => <option key={name} value={name}>{name}</option>)}
                    </select>
                  )}
                </>
              )}
            </div>

            <div>
              <FieldLabel>Wapsi kab tak?</FieldLabel>
              <div className="flex flex-wrap gap-2">
                {dueOptions.map(option => (
                  <button key={option.label} type="button" onClick={() => { setDueDate(option.value); setLoanFormError(null); }} className={chipClass(dueDate === option.value)}>
                    {option.label}
                  </button>
                ))}
              </div>
              {dueDate && <p className="text-xs text-[#A9BDCC] mt-2">{loanDate(dueDate)} tak</p>}
            </div>

            <div>
              <button type="button" onClick={() => setShowLoanDetails(v => !v)} aria-expanded={showLoanDetails} className="w-full min-h-[44px] flex items-center justify-between text-sm font-semibold text-[#A9BDCC]">
                <span>Tareekh, number, note</span>
                <ChevronDown className={`w-4 h-4 transition-transform ${showLoanDetails ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              {showLoanDetails && (
                <div className="space-y-4 pt-2">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <FieldLabel htmlFor="loan-date">Entry ki tareekh</FieldLabel>
                      <input id="loan-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
                    </div>
                    <div className="min-w-0">
                      <FieldLabel htmlFor="loan-due">Wapsi ki tareekh</FieldLabel>
                      <input id="loan-due" type="date" value={dueDate} min={date} onChange={(e) => setDueDate(e.target.value)} className={inputClass} />
                    </div>
                  </div>
                  <div>
                    <FieldLabel htmlFor="loan-phone">Phone number (WhatsApp ke liye)</FieldLabel>
                    <input id="loan-phone" type="tel" inputMode="tel" value={personPhone} onChange={(e) => setPersonPhone(e.target.value)} placeholder="0300-1234567" className={inputClass} />
                  </div>
                  <div>
                    <FieldLabel htmlFor="loan-note">Note</FieldLabel>
                    <input id="loan-note" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Jaise dukan ka kiraya, cash" className={inputClass} />
                  </div>
                </div>
              )}
            </div>

            {editingLoan && getLoanPaid(editingLoan) > 0 && (
              <p className="text-xs text-[#A9BDCC]">Is mein se {formatCurrency(getLoanPaid(editingLoan))} pehle hi wapas ho chuke hain.</p>
            )}
          </form>
        </Sheet>
      )}

      {/* Add / edit payment */}
      {(paymentLoan || quickPay) && (
        <Sheet
          title={editingPayment ? 'Wapsi badlein' : LOAN_TEXT[quickPay ? quickPay.type : paymentLoan!.type].payTitle}
          subtitle={quickPay
            ? `${quickPay.personName}, baqaya ${formatCurrency(quickPay.room)}`
            : `${paymentLoan!.personName}, baqaya ${formatCurrency(getLoanBalance(paymentLoan!))}`}
          onClose={closePayment}
          footer={
            <>
              {paymentError && <p role="alert" className="text-sm font-semibold text-[#FF8296] mb-2">{paymentError}</p>}
              <div className="flex gap-2">
                {editingPayment && paymentLoan && (
                  <button type="button" onClick={() => handleDeletePayment(paymentLoan.id, editingPayment.id)} className="flex-1 min-h-[48px] rounded-2xl bg-[#102638] text-[#FF8296] font-semibold text-sm">Delete</button>
                )}
                <button type="submit" form="loan-payment-form" className={`${primaryButton} flex-[2]`}>Save</button>
              </div>
            </>
          }
        >
          <form id="loan-payment-form" onSubmit={handleSavePayment} noValidate className="space-y-5">
            <div>
              <AmountInput value={paymentAmount} onChange={(v) => { setPaymentAmount(v); setPaymentError(null); }} autoFocus />
              <div className="flex flex-wrap gap-2 mt-3">
                {[
                  { label: 'Poora', value: paymentRoom },
                  { label: 'Aadha', value: Math.round(paymentRoom / 2) },
                  ...[1000, 5000, 10000].filter(v => v < paymentRoom).map(v => ({ label: formatAmount(v), value: v }))
                ].map(chip => (
                  <button key={chip.label} type="button" onClick={() => { setPaymentAmount(String(chip.value)); setPaymentError(null); }} className={chipClass(paymentAmount === String(chip.value))}>
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <FieldLabel htmlFor="payment-date">Tareekh</FieldLabel>
              <input id="payment-date" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className={inputClass} />
            </div>
            <div>
              <FieldLabel htmlFor="payment-note">Note</FieldLabel>
              <input id="payment-note" type="text" value={paymentNote} onChange={(e) => setPaymentNote(e.target.value)} placeholder="Jaise JazzCash, cash" className={inputClass} />
            </div>
          </form>
        </Sheet>
      )}

      {/* Pick whose payment this is */}
      {payPickerOpen && (
        <Sheet title="Kis ki wapsi?" onClose={() => setPayPickerOpen(false)}>
          {people.every(g => g.totalGivenRemaining <= 0 && g.totalTakenRemaining <= 0) ? (
            <p className="text-sm text-[#A9BDCC] py-6 text-center">Kisi ka hisaab baqi nahi, sab barabar hai.</p>
          ) : (
            <div className="divide-y divide-[#102638]">
              {people.flatMap(g => (['given', 'taken'] as const).map(type => {
                const left = type === 'given' ? g.totalGivenRemaining : g.totalTakenRemaining;
                if (left <= 0) return null;
                const net = type === 'given' ? 1 : -1;
                return (
                  <button key={`${g.key}_${type}`} type="button" onClick={() => openQuickPay(g, type)} className="w-full flex items-center gap-3 py-3 text-left">
                    <PersonAvatar name={g.personName} net={0} size={40} />
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold text-[#F4F8FB] truncate">{g.personName}</span>
                      <span className="block text-xs text-[#A9BDCC]">{balanceWord(net)}</span>
                    </span>
                    <span className={`font-bold tabular-nums ${balanceColor(net)}`}>{formatAmount(left)}</span>
                  </button>
                );
              }))}
            </div>
          )}
        </Sheet>
      )}
    </div>
  );
};
