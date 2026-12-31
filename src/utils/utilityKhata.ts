import type { UtilityBill, UtilityPayment } from '../types/index.ts';
import { addMoney, subtractMoney } from './money.ts';
import { calculateSaleemTotalBill } from './utilityCalculations.ts';
import { addMonthsLocalDate } from './dateTime.ts';
import { formatCurrency, getMonthYearFormatted } from './formatters.ts';

export const DEFAULT_WATER_BILL = 1550;

/** One month of a person's utility khata. Balance > 0: they still owe; < 0: they paid extra. */
export interface UtilityMonth {
  bill: UtilityBill;
  payments: UtilityPayment[];
  total: number;
  paid: number;
  balance: number;
}

export interface UtilityKhata {
  /** Newest month first. */
  months: UtilityMonth[];
  total: number;
  paid: number;
  balance: number;
}

/** Only payments attached to the given bills count, so the total always equals the sum of the months. */
export function buildUtilityKhata(bills: UtilityBill[], payments: UtilityPayment[]): UtilityKhata {
  const byBill = new Map<string, UtilityPayment[]>();
  for (const payment of payments) {
    const list = byBill.get(payment.utilityBillId);
    if (list) list.push(payment);
    else byBill.set(payment.utilityBillId, [payment]);
  }
  const months = [...bills]
    .sort((a, b) => b.monthYear.localeCompare(a.monthYear))
    .map((bill): UtilityMonth => {
      const own = (byBill.get(bill.id) || []).sort((a, b) => a.paymentDate.localeCompare(b.paymentDate));
      const total = Math.round(bill.totalBill);
      const paid = own.reduce((sum, p) => addMoney(sum, p.amount), 0);
      return { bill, payments: own, total, paid, balance: subtractMoney(total, paid) };
    });
  const total = months.reduce((sum, m) => addMoney(sum, m.total), 0);
  const paid = months.reduce((sum, m) => addMoney(sum, m.paid), 0);
  return { months, total, paid, balance: subtractMoney(total, paid) };
}

/** Month a new bill most likely belongs to: this month, or the one after the latest bill if this month is done. */
export function suggestBillMonth(bills: UtilityBill[], currentMonth: string): string {
  if (!bills.some(b => b.monthYear === currentMonth)) return currentMonth;
  const latest = bills.reduce((max, b) => (b.monthYear > max ? b.monthYear : max), currentMonth);
  return addMonthsLocalDate(latest, 1);
}

/** Water rarely changes, so start from the last amount that was entered. */
export function suggestWaterBill(bills: UtilityBill[]): number {
  const latest = [...bills].sort((a, b) => b.monthYear.localeCompare(a.monthYear)).find(b => b.water > 0);
  return latest ? latest.water : DEFAULT_WATER_BILL;
}

/** True when the saved share was typed by hand rather than worked out by the formula. */
export function hasCustomTotal(bill: UtilityBill): boolean {
  return Math.abs(bill.totalBill - calculateSaleemTotalBill(bill.electricity, bill.gas, bill.water)) > 1;
}

/** Electricity change against the calendar month before, or null when either is not recorded. */
export function electricityChange(months: UtilityMonth[], month: UtilityMonth): number | null {
  const before = months.find(m => m.bill.monthYear === addMonthsLocalDate(month.bill.monthYear, -1));
  if (!before || before.bill.electricity <= 0 || month.bill.electricity <= 0) return null;
  return subtractMoney(month.bill.electricity, before.bill.electricity);
}

const balanceLine = (label: string, balance: number) =>
  balance > 0 ? `${label} baqi: ${formatCurrency(balance)}`
    : balance < 0 ? `${label} zyada mile: ${formatCurrency(-balance)}`
      : `${label}: barabar`;

export function buildUtilityMonthMessage(personName: string, month: UtilityMonth, khata: UtilityKhata): string {
  const { bill } = month;
  const parts = hasCustomTotal(bill)
    ? []
    : [
        `Bijli: ${formatCurrency(bill.electricity)}`,
        `Gas ${formatCurrency(bill.gas)} + Paani ${formatCurrency(bill.water)}, teesra hissa: ${formatCurrency(bill.saleemWaterGasShare)}`
      ];
  return [
    `*${getMonthYearFormatted(bill.monthYear)} ka bill* (${personName})`,
    ...parts,
    `Aap ka bill: ${formatCurrency(month.total)}`,
    `Mile: ${formatCurrency(month.paid)}`,
    `*${balanceLine('Is mahine ka', month.balance)}*`,
    ...(khata.months.length > 1 ? [balanceLine('Sab mahine mila kar', khata.balance)] : [])
  ].join('\n');
}

export function buildUtilityKhataMessage(personName: string, khata: UtilityKhata): string {
  const open = khata.months.filter(m => m.balance !== 0).slice(0, 12).reverse();
  return [
    `*Bijli, gas, paani ka hisaab* (${personName})`,
    ...open.map(m => `${getMonthYearFormatted(m.bill.monthYear)}: ${formatCurrency(Math.abs(m.balance))} ${m.balance > 0 ? 'baqi' : 'zyada mile'}`),
    `Kul bill: ${formatCurrency(khata.total)}`,
    `Kul mile: ${formatCurrency(khata.paid)}`,
    `*${balanceLine('Kul', khata.balance)}*`
  ].join('\n');
}
