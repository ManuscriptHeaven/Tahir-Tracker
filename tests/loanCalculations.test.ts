import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getLoanBalance,
  getLoanDueStatus,
  buildLoanPersonSummaries,
  calculateLoanTotals,
  validateLoanPayment,
  validateLoanPrincipal,
  getLoanStatusAfterPayments,
  toWhatsAppNumber,
  buildLoanWhatsAppMessage,
  buildPersonLedger
} from '../src/utils/loanCalculations.ts';
import { litresFromAmount, getLatestPricePerLitre, percentChange } from '../src/utils/petrolCalculations.ts';
import type { LoanTransaction, PetrolRefill } from '../src/types/index.ts';

const loan = (over: Partial<LoanTransaction>): LoanTransaction => ({
  id: over.id || 'l1',
  personName: 'Saleem',
  type: 'given',
  principalAmount: 10000,
  date: '2026-11-01',
  status: 'active',
  payments: [],
  createdAt: '2026-11-01T00:00:00Z',
  ...over
});

const TODAY = '2026-12-04';

describe('loan balances and due dates', () => {
  it('balance subtracts payments and never goes negative', () => {
    assert.equal(getLoanBalance(loan({ payments: [{ id: 'p', amount: 4000, date: TODAY, createdAt: '' }] })), 6000);
    assert.equal(getLoanBalance(loan({ payments: [{ id: 'p', amount: 12000, date: TODAY, createdAt: '' }] })), 0);
  });

  it('classifies overdue, due today, due soon, upcoming, none and settled', () => {
    assert.equal(getLoanDueStatus(loan({ dueDate: '2026-12-01' }), TODAY).kind, 'overdue');
    assert.equal(getLoanDueStatus(loan({ dueDate: '2026-12-01' }), TODAY).label, 'Overdue 3 days');
    assert.equal(getLoanDueStatus(loan({ dueDate: TODAY }), TODAY).kind, 'due_today');
    assert.equal(getLoanDueStatus(loan({ dueDate: '2026-12-10' }), TODAY).kind, 'due_soon');
    assert.equal(getLoanDueStatus(loan({ dueDate: '2027-01-10' }), TODAY).kind, 'upcoming');
    assert.equal(getLoanDueStatus(loan({}), TODAY).kind, 'no_due');
    const paid = loan({ dueDate: '2026-12-01', payments: [{ id: 'p', amount: 10000, date: TODAY, createdAt: '' }] });
    assert.equal(getLoanDueStatus(paid, TODAY).kind, 'settled');
  });

  it('crosses month and year boundaries correctly', () => {
    assert.equal(getLoanDueStatus(loan({ dueDate: '2027-01-01' }), '2026-12-31').days, 1);
  });
});

describe('person summaries', () => {
  const loans = [
    loan({ id: 'a', personName: 'Ali', principalAmount: 5000 }),
    loan({ id: 'b', personName: 'saleem ', principalAmount: 20000, dueDate: '2026-11-20' }),
    loan({ id: 'c', personName: 'Saleem', type: 'taken', principalAmount: 3000 }),
    loan({ id: 'd', personName: 'Zara', principalAmount: 1000, payments: [{ id: 'p', amount: 1000, date: TODAY, createdAt: '' }] })
  ];
  const groups = buildLoanPersonSummaries(loans, TODAY);

  it('merges names case-insensitively and nets given against taken', () => {
    const saleem = groups.find(g => g.key === 'saleem')!;
    assert.equal(saleem.transactions.length, 2);
    assert.equal(saleem.netBalance, 17000);
    assert.equal(saleem.overdueAmount, 20000);
  });

  it('puts overdue people first and settled people last', () => {
    assert.equal(groups[0].key, 'saleem');
    assert.equal(groups[groups.length - 1].key, 'zara');
  });

  it('totals outstanding, overdue and net', () => {
    const t = calculateLoanTotals(loans, TODAY);
    assert.equal(t.givenOutstanding, 25000);
    assert.equal(t.takenOutstanding, 3000);
    assert.equal(t.net, 22000);
    assert.equal(t.overdueReceivable, 20000);
    assert.equal(t.overduePeople, 1);
  });
});

describe('payment and amount checks', () => {
  it('rejects zero and overpayments', () => {
    assert.ok(validateLoanPayment(0, 5000));
    assert.ok(validateLoanPayment(5001, 5000));
    assert.equal(validateLoanPayment(5000, 5000), null);
  });

  it('does not let an edited loan drop below what was already paid', () => {
    assert.ok(validateLoanPrincipal(3000, 4000));
    assert.equal(validateLoanPrincipal(4000, 4000), null);
  });

  it('marks completed once fully paid', () => {
    assert.equal(getLoanStatusAfterPayments(1000, 999), 'active');
    assert.equal(getLoanStatusAfterPayments(1000, 1000), 'completed');
  });
});

describe('WhatsApp', () => {
  it('converts Pakistani numbers for wa.me', () => {
    assert.equal(toWhatsAppNumber('0300-1234567'), '923001234567');
    assert.equal(toWhatsAppNumber('+92 300 1234567'), '923001234567');
    assert.equal(toWhatsAppNumber('3001234567'), '923001234567');
    assert.equal(toWhatsAppNumber(''), null);
  });

  it('writes a reminder with the balance', () => {
    const [g] = buildLoanPersonSummaries([loan({ dueDate: '2026-11-20' })], TODAY);
    const msg = buildLoanWhatsAppMessage(g);
    assert.match(msg, /Saleem/);
    assert.match(msg, /Rs 10,000/);
  });
});

describe('petrol helpers', () => {
  it('works out litres from rupees at the pump', () => {
    assert.equal(litresFromAmount(2000, 265), 7.55);
    assert.equal(litresFromAmount(0, 265), 0);
    assert.equal(litresFromAmount(2000, 0), 0);
  });

  it('uses the most recent refill price', () => {
    const r = (date: string, price: number) => ({ id: date, date, pricePerLitre: price, odometerReading: 1, litres: 1, totalCost: price, distanceTravelled: 0, mileageKmpl: 0, costPerKm: 0, createdAt: date }) as PetrolRefill;
    assert.equal(getLatestPricePerLitre([r('2026-10-01', 250), r('2026-11-15', 262), r('2026-11-01', 255)]), 262);
    assert.equal(getLatestPricePerLitre([], 270), 270);
  });

  it('compares months', () => {
    assert.equal(percentChange(110, 100), 10);
    assert.equal(percentChange(50, 0), null);
  });
});

describe('quick entry helpers', () => {
  it('spreads a payment over open loans, oldest first', async () => {
    const { allocatePaymentAcrossLoans } = await import('../src/utils/loanCalculations.ts');
    const loans = [
      loan({ id: 'new', date: '2026-11-20', principalAmount: 10000 }),
      loan({ id: 'old', date: '2026-10-01', principalAmount: 5000, payments: [{ id: 'p', amount: 2000, date: '2026-10-05', createdAt: '' }] }),
      loan({ id: 'other', personName: 'Ali', date: '2026-09-01' }),
      loan({ id: 'taken', type: 'taken', date: '2026-09-01' })
    ];
    assert.deepEqual(allocatePaymentAcrossLoans(loans, 'saleem', 'given', 7000), [
      { loanId: 'old', amount: 3000 },
      { loanId: 'new', amount: 4000 }
    ]);
  });

  it('lists recent people first', async () => {
    const { getRecentPeople } = await import('../src/utils/loanCalculations.ts');
    const loans = [
      loan({ id: '1', personName: 'Ali', date: '2026-10-01', createdAt: '2026-10-01' }),
      loan({ id: '2', personName: 'Saleem', date: '2026-11-01', createdAt: '2026-11-01' }),
      loan({ id: '3', personName: 'ali', date: '2026-09-01', createdAt: '2026-09-01', payments: [{ id: 'p', amount: 1, date: '2026-11-15', createdAt: '' }] })
    ];
    assert.deepEqual(getRecentPeople(loans), ['ali', 'Saleem']);
  });
});

describe('person khata', () => {
  const pay = (id: string, amount: number, date: string) => ({ id, amount, date, createdAt: `${date}T10:00:00Z` });

  it('merges loans and payments newest first with a running balance', () => {
    const rows = buildPersonLedger([
      loan({ id: 'g', principalAmount: 50000, date: '2026-09-10', createdAt: '2026-09-10T09:00:00Z', payments: [pay('p1', 20000, '2026-10-15')] }),
      loan({ id: 't', type: 'taken', principalAmount: 40000, date: '2026-10-20', createdAt: '2026-10-20T09:00:00Z', payments: [pay('p2', 5000, '2026-11-01')] })
    ]);
    assert.deepEqual(rows.map(r => [r.date, r.kind, r.direction, r.balance]), [
      ['2026-11-01', 'payment', 'out', -5000],
      ['2026-10-20', 'loan', 'in', -10000],
      ['2026-10-15', 'payment', 'in', 30000],
      ['2026-09-10', 'loan', 'out', 50000]
    ]);
  });

  it('puts a loan before its same-day payment and ends on the net balance', () => {
    const loans = [loan({ id: 'a', date: TODAY, createdAt: `${TODAY}T09:00:00Z`, payments: [pay('p', 4000, TODAY)] })];
    const rows = buildPersonLedger(loans);
    assert.deepEqual(rows.map(r => r.kind), ['payment', 'loan']);
    assert.equal(rows[0].balance, buildLoanPersonSummaries(loans, TODAY)[0].netBalance);
  });
});

it('sorts people without a return date by the bigger amount first', () => {
  const people = buildLoanPersonSummaries([
    loan({ id: 'a', personName: 'Bilal', principalAmount: 2500, date: '2026-11-20' }),
    loan({ id: 'b', personName: 'Tayyab', principalAmount: 8000 })
  ], TODAY);
  assert.deepEqual(people.map(p => p.personName), ['Tayyab', 'Bilal']);
});
