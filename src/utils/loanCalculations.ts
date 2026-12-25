/**
 * Loan (Udhaar) helpers: balances, due-date status, person grouping,
 * payment checks and WhatsApp reminder text. Pure functions so they can be tested.
 */
import type { LoanPayment, LoanTransaction, PersonLoanGroup } from '../types/index.ts';
import { addMoney, subtractMoney } from './money.ts';

export const DUE_SOON_DAYS = 7;

export type LoanDueKind = 'settled' | 'no_due' | 'overdue' | 'due_today' | 'due_soon' | 'upcoming';

export interface LoanDueStatus {
  kind: LoanDueKind;
  /** Days until due (negative when overdue). Null when there is no due date. */
  days: number | null;
  label: string;
}

export interface LoanPersonSummary extends PersonLoanGroup {
  key: string;
  /** Outstanding amount on loans that are past their due date. */
  overdueAmount: number;
  overdueCount: number;
  /** Outstanding amount due within DUE_SOON_DAYS (including today). */
  dueSoonAmount: number;
  /** Earliest due date among loans that still have a balance. */
  nextDueDate: string | null;
  /** Most urgent due status across this person's open loans. */
  dueStatus: LoanDueStatus;
  lastActivityDate: string;
}

export function getLoanPaid(loan: Pick<LoanTransaction, 'payments'>): number {
  return (loan.payments || []).reduce((sum, p) => addMoney(sum, p.amount), 0);
}

export function getLoanBalance(loan: Pick<LoanTransaction, 'payments' | 'principalAmount'>): number {
  return Math.max(0, subtractMoney(loan.principalAmount, getLoanPaid(loan)));
}

export function getLoanProgressPercent(loan: Pick<LoanTransaction, 'payments' | 'principalAmount'>): number {
  if (!loan.principalAmount || loan.principalAmount <= 0) return 0;
  return Math.min(100, Math.round((getLoanPaid(loan) / loan.principalAmount) * 100));
}

function toUtcDay(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1) / 86400000;
}

export function daysBetween(fromDate: string, toDate: string): number {
  return Math.round(toUtcDay(toDate) - toUtcDay(fromDate));
}

export function getLoanDueStatus(
  loan: Pick<LoanTransaction, 'payments' | 'principalAmount' | 'dueDate'>,
  today: string
): LoanDueStatus {
  if (getLoanBalance(loan) <= 0) return { kind: 'settled', days: null, label: 'Settled' };
  if (!loan.dueDate) return { kind: 'no_due', days: null, label: 'No due date' };
  const days = daysBetween(today, loan.dueDate);
  if (days < 0) {
    const late = Math.abs(days);
    return { kind: 'overdue', days, label: `Overdue ${late} ${late === 1 ? 'day' : 'days'}` };
  }
  if (days === 0) return { kind: 'due_today', days, label: 'Due today' };
  if (days <= DUE_SOON_DAYS) return { kind: 'due_soon', days, label: `Due in ${days} ${days === 1 ? 'day' : 'days'}` };
  return { kind: 'upcoming', days, label: `Due in ${days} days` };
}

const URGENCY: Record<LoanDueKind, number> = {
  overdue: 0,
  due_today: 1,
  due_soon: 2,
  upcoming: 3,
  no_due: 4,
  settled: 5
};

export function compareDueUrgency(a: LoanDueStatus, b: LoanDueStatus): number {
  const diff = URGENCY[a.kind] - URGENCY[b.kind];
  if (diff !== 0) return diff;
  const aDays = a.days ?? Infinity;
  const bDays = b.days ?? Infinity;
  // Infinity - Infinity is NaN, which would break the sort.
  return aDays === bDays ? 0 : aDays - bDays;
}

export function personKey(name: string): string {
  return name.trim().toLowerCase();
}

/** Groups loans by person and sorts the most urgent people first. */
export function buildLoanPersonSummaries(loans: LoanTransaction[], today: string): LoanPersonSummary[] {
  const map = new Map<string, LoanPersonSummary>();

  for (const loan of loans) {
    const key = personKey(loan.personName);
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        personName: loan.personName.trim(),
        personPhone: loan.personPhone,
        totalGiven: 0,
        totalGivenReceived: 0,
        totalGivenRemaining: 0,
        totalTaken: 0,
        totalTakenRepaid: 0,
        totalTakenRemaining: 0,
        netBalance: 0,
        transactions: [],
        overdueAmount: 0,
        overdueCount: 0,
        dueSoonAmount: 0,
        nextDueDate: null,
        dueStatus: { kind: 'settled', days: null, label: 'Settled' },
        lastActivityDate: loan.date
      };
      map.set(key, group);
    }

    group.transactions.push(loan);
    if (!group.personPhone && loan.personPhone) group.personPhone = loan.personPhone;

    const paid = getLoanPaid(loan);
    const balance = getLoanBalance(loan);
    if (loan.type === 'given') {
      group.totalGiven = addMoney(group.totalGiven, loan.principalAmount);
      group.totalGivenReceived = addMoney(group.totalGivenReceived, paid);
      group.totalGivenRemaining = addMoney(group.totalGivenRemaining, balance);
    } else {
      group.totalTaken = addMoney(group.totalTaken, loan.principalAmount);
      group.totalTakenRepaid = addMoney(group.totalTakenRepaid, paid);
      group.totalTakenRemaining = addMoney(group.totalTakenRemaining, balance);
    }

    const status = getLoanDueStatus(loan, today);
    if (status.kind === 'overdue') {
      group.overdueAmount = addMoney(group.overdueAmount, balance);
      group.overdueCount += 1;
    }
    if (status.kind === 'due_today' || status.kind === 'due_soon') {
      group.dueSoonAmount = addMoney(group.dueSoonAmount, balance);
    }
    if (balance > 0 && loan.dueDate && (!group.nextDueDate || loan.dueDate < group.nextDueDate)) {
      group.nextDueDate = loan.dueDate;
    }
    if (compareDueUrgency(status, group.dueStatus) < 0) group.dueStatus = status;

    const activity = [loan.date, ...(loan.payments || []).map(p => p.date)].sort().pop() || loan.date;
    if (activity > group.lastActivityDate) group.lastActivityDate = activity;
  }

  const groups = Array.from(map.values());
  for (const g of groups) {
    g.netBalance = subtractMoney(g.totalGivenRemaining, g.totalTakenRemaining);
    // Newest entries first inside a person's ledger.
    g.transactions.sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  return groups.sort((a, b) => {
    const urgency = compareDueUrgency(a.dueStatus, b.dueStatus);
    if (urgency !== 0) return urgency;
    const amount = Math.abs(b.netBalance) - Math.abs(a.netBalance);
    if (amount !== 0) return amount;
    return b.lastActivityDate.localeCompare(a.lastActivityDate);
  });
}

export interface LoanTotals {
  givenOutstanding: number;
  givenTotal: number;
  takenOutstanding: number;
  takenTotal: number;
  net: number;
  overdueReceivable: number;
  overduePayable: number;
  overduePeople: number;
  dueSoonReceivable: number;
  dueSoonPayable: number;
}

export function calculateLoanTotals(loans: LoanTransaction[], today: string): LoanTotals {
  const totals: LoanTotals = {
    givenOutstanding: 0, givenTotal: 0, takenOutstanding: 0, takenTotal: 0, net: 0,
    overdueReceivable: 0, overduePayable: 0, overduePeople: 0,
    dueSoonReceivable: 0, dueSoonPayable: 0
  };
  const overduePeople = new Set<string>();
  for (const loan of loans) {
    const balance = getLoanBalance(loan);
    const status = getLoanDueStatus(loan, today);
    const isGiven = loan.type === 'given';
    if (isGiven) {
      totals.givenTotal = addMoney(totals.givenTotal, loan.principalAmount);
      totals.givenOutstanding = addMoney(totals.givenOutstanding, balance);
    } else {
      totals.takenTotal = addMoney(totals.takenTotal, loan.principalAmount);
      totals.takenOutstanding = addMoney(totals.takenOutstanding, balance);
    }
    if (status.kind === 'overdue') {
      overduePeople.add(personKey(loan.personName));
      if (isGiven) totals.overdueReceivable = addMoney(totals.overdueReceivable, balance);
      else totals.overduePayable = addMoney(totals.overduePayable, balance);
    }
    if (status.kind === 'due_today' || status.kind === 'due_soon') {
      if (isGiven) totals.dueSoonReceivable = addMoney(totals.dueSoonReceivable, balance);
      else totals.dueSoonPayable = addMoney(totals.dueSoonPayable, balance);
    }
  }
  totals.net = subtractMoney(totals.givenOutstanding, totals.takenOutstanding);
  totals.overduePeople = overduePeople.size;
  return totals;
}

/** Returns an error message when a payment amount is not allowed, otherwise null. */
export function validateLoanPayment(amount: number, remainingBalance: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return 'Enter an amount greater than 0.';
  if (amount > remainingBalance + 0.001) {
    return `This is more than the ${Math.round(remainingBalance).toLocaleString('en-PK')} PKR still left on this loan.`;
  }
  return null;
}

/** Returns an error when an edited loan amount would be smaller than what was already paid. */
export function validateLoanPrincipal(amount: number, alreadyPaid: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return 'Enter a loan amount greater than 0.';
  if (amount + 0.001 < alreadyPaid) {
    return `Amount can't be less than the ${Math.round(alreadyPaid).toLocaleString('en-PK')} PKR already paid.`;
  }
  return null;
}

export function getLoanStatusAfterPayments(principal: number, paid: number): 'active' | 'completed' {
  return paid + 0.001 >= principal ? 'completed' : 'active';
}

/** Turns a Pakistani number like 0300-1234567 into 923001234567 for wa.me links. */
export function toWhatsAppNumber(phone?: string): string | null {
  if (!phone) return null;
  let digits = phone.replace(/[^0-9]/g, '');
  if (!digits) return null;
  if (digits.startsWith('0092')) digits = digits.slice(2);
  else if (digits.startsWith('03') && digits.length === 11) digits = '92' + digits.slice(1);
  else if (digits.startsWith('3') && digits.length === 10) digits = '92' + digits;
  return digits.length >= 10 ? digits : null;
}

const pkr = (n: number) => `Rs ${Math.round(n).toLocaleString('en-PK')}`;

function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Polite Roman Urdu reminder / statement for WhatsApp. */
export function buildLoanWhatsAppMessage(group: LoanPersonSummary): string {
  const lines: string[] = [`Assalam-o-Alaikum ${group.personName},`, ''];
  if (group.netBalance > 0) {
    lines.push(`Yaad dihani: aap ki taraf ${pkr(group.netBalance)} baqaya hain.`);
    if (group.overdueAmount > 0) {
      lines.push(`Is mein se ${pkr(group.overdueAmount)} ki tareekh guzar chuki hai.`);
    } else if (group.nextDueDate) {
      lines.push(`Wapsi ki tareekh: ${formatShortDate(group.nextDueDate)}.`);
    }
    if (group.totalGivenReceived > 0) {
      lines.push(`(Kul diye: ${pkr(group.totalGiven)}, wapis mile: ${pkr(group.totalGivenReceived)})`);
    }
    lines.push('', 'Meherbani farma kar jald ada kar dein. Shukriya!');
  } else if (group.netBalance < 0) {
    lines.push(`Hisaab: meri taraf aap ke ${pkr(Math.abs(group.netBalance))} baqaya hain.`);
    if (group.totalTakenRepaid > 0) {
      lines.push(`(Kul liye: ${pkr(group.totalTaken)}, wapis kiye: ${pkr(group.totalTakenRepaid)})`);
    }
    lines.push('', 'Shukriya!');
  } else {
    lines.push('Hamara hisaab barabar ho gaya hai. Koi raqam baqaya nahi.', '', 'Shukriya!');
  }
  return lines.join('\n');
}

export interface PaymentAllocation {
  loanId: string;
  amount: number;
}

/**
 * Splits one payment from a person across their open loans of one direction,
 * oldest loan first, so "Saleem gave back 15,000" settles loans in order.
 */
export function allocatePaymentAcrossLoans(
  loans: LoanTransaction[],
  personName: string,
  type: 'given' | 'taken',
  amount: number
): PaymentAllocation[] {
  const key = personKey(personName);
  const open = loans
    .filter(l => personKey(l.personName) === key && l.type === type && getLoanBalance(l) > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || '').localeCompare(b.createdAt || ''));
  const result: PaymentAllocation[] = [];
  let left = amount;
  for (const loan of open) {
    if (left <= 0.001) break;
    const take = Math.min(getLoanBalance(loan), left);
    result.push({ loanId: loan.id, amount: Math.round(take * 100) / 100 });
    left = subtractMoney(left, take);
  }
  return result;
}

/** People ordered by most recent activity, for one-tap picking in the add form. */
export function getRecentPeople(loans: LoanTransaction[], limit = 8): string[] {
  const latest = new Map<string, { name: string; when: string }>();
  for (const loan of loans) {
    const key = personKey(loan.personName);
    const when = [loan.date, loan.createdAt || '', ...(loan.payments || []).map(p => p.date)].sort().pop() || loan.date;
    const prev = latest.get(key);
    if (!prev || when > prev.when) latest.set(key, { name: loan.personName.trim(), when });
  }
  return Array.from(latest.values())
    .sort((a, b) => b.when.localeCompare(a.when))
    .slice(0, limit)
    .map(p => p.name);
}

export interface LoanLedgerEntry {
  id: string;
  kind: 'loan' | 'payment';
  loan: LoanTransaction;
  payment?: LoanPayment;
  date: string;
  amount: number;
  /** 'out' = money left your hand (lent, or paid back); 'in' = money came to you. */
  direction: 'out' | 'in';
  /** Net balance after this entry. Positive = they owe you, negative = you owe them. */
  balance: number;
}

/** One person's loans and payments as a single khata with a running balance, newest first. */
export function buildPersonLedger(loans: LoanTransaction[]): LoanLedgerEntry[] {
  const rows: LoanLedgerEntry[] = [];
  for (const loan of loans) {
    const given = loan.type === 'given';
    rows.push({
      id: loan.id, kind: 'loan', loan, date: loan.date, amount: loan.principalAmount,
      direction: given ? 'out' : 'in', balance: 0
    });
    for (const payment of loan.payments || []) {
      rows.push({
        id: `${loan.id}_${payment.id}`, kind: 'payment', loan, payment, date: payment.date, amount: payment.amount,
        direction: given ? 'in' : 'out', balance: 0
      });
    }
  }
  const createdAt = (r: LoanLedgerEntry) => (r.payment ? r.payment.createdAt : r.loan.createdAt) || '';
  rows.sort((a, b) =>
    a.date.localeCompare(b.date) ||
    createdAt(a).localeCompare(createdAt(b)) ||
    (a.kind === b.kind ? 0 : a.kind === 'loan' ? -1 : 1)
  );
  let balance = 0;
  for (const row of rows) {
    balance = row.direction === 'out' ? addMoney(balance, row.amount) : subtractMoney(balance, row.amount);
    row.balance = balance;
  }
  return rows.reverse();
}
