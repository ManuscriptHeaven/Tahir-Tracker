import type { MilkConsumer, MilkDailyLog, MilkMonthlyRecord } from '../types/index.ts';
import { calculateMilkMonth, getMilkRemainingAmount, isMilkDayActive } from './milkCalculations.ts';
import { normalizeMoney } from './money.ts';

/**
 * Everything the Milk Supply Report shows, built once so the on-screen report,
 * the print/JPG copy and the WhatsApp / copy text always agree.
 */

export type MilkDayStatus = 'normal' | 'missed' | 'less' | 'more' | 'not-started';

export interface MilkReportDay {
  day: number;
  date: string;
  status: MilkDayStatus;
  kg: number;
}

export interface MilkReportPerson {
  id: string;
  name: string;
  quota: number;
  startDate: string;
  eligibleDays: number;
  suppliedKg: number;
  missedDays: number;
  cost: number;
  days: MilkReportDay[];
  /** Days with no milk, e.g. [3, 4, 5]. */
  missed: number[];
  /** Days with a different amount than the daily quota, grouped by kg. */
  changed: { kg: number; days: number[] }[];
}

export interface MilkReportData {
  month: string;
  rate: number;
  daysInMonth: number;
  people: MilkReportPerson[];
  totalKg: number;
  totalMissedDays: number;
  totalShortKg: number;
  bill: number;
  previousBalance: number;
  totalDue: number;
  paid: number;
  remaining: number;
  /** Anything the remaining amount includes beyond bill + previous - paid (a manual edit). */
  adjustment: number;
  paymentMethod?: string;
  status: 'paid' | 'partial' | 'unpaid';
}

export function buildMilkReport(
  consumers: MilkConsumer[],
  logs: MilkDailyLog[],
  records: MilkMonthlyRecord[],
  month: string,
  rate: number
): MilkReportData {
  const totals = calculateMilkMonth(consumers, logs, month, rate);
  const logMap = new Map(logs.map(log => [`${log.date}_${log.consumerId}`, log]));
  const [year, monthNumber] = month.split('-').map(Number);
  const daysInMonth = new Date(year, monthNumber, 0).getDate();

  const people = consumers.map(consumer => {
    const stat = totals.consumerStats[consumer.id];
    const quota = Number(consumer.defaultDailyKg);
    const days: MilkReportDay[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const date = `${month}-${String(day).padStart(2, '0')}`;
      if (!isMilkDayActive(consumer, date)) {
        days.push({ day, date, status: 'not-started', kg: 0 });
        continue;
      }
      const log = logMap.get(`${date}_${consumer.id}`);
      const kg = Number(log ? log.actualKg : quota);
      // Same rule as calculateMilkMonth, so the grid matches the bill.
      const missed = log?.status === 'missed' || (log?.status !== 'custom' && kg === 0);
      const status: MilkDayStatus = missed ? 'missed' : kg < quota ? 'less' : kg > quota ? 'more' : 'normal';
      days.push({ day, date, status, kg: missed ? 0 : kg });
    }

    const changedMap = new Map<number, number[]>();
    days.filter(d => d.status === 'less' || d.status === 'more').forEach(d => {
      changedMap.set(d.kg, [...(changedMap.get(d.kg) || []), d.day]);
    });

    return {
      id: consumer.id,
      name: consumer.name,
      quota,
      startDate: stat.startDate,
      eligibleDays: stat.eligibleDays,
      suppliedKg: stat.suppliedKg,
      missedDays: stat.missedDays,
      cost: stat.cost,
      days,
      missed: days.filter(d => d.status === 'missed').map(d => d.day),
      changed: [...changedMap.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([kg, list]) => ({ kg, days: list }))
    };
  });

  const record = records.find(r => r.monthYear === month);
  const latestPrior = records
    .filter(r => r.monthYear < month)
    .sort((a, b) => b.monthYear.localeCompare(a.monthYear))[0];
  const previousBalance = Number(record?.previousRemaining ?? latestPrior?.remainingAmount ?? 0);
  const paid = Number(record?.paidAmount || 0);
  const bill = totals.totalMonthlyAmount;
  const totalDue = normalizeMoney(bill + previousBalance);
  const remaining = getMilkRemainingAmount(record, bill, previousBalance);
  const adjustment = normalizeMoney(remaining - Math.max(0, totalDue - paid));

  return {
    month,
    rate,
    daysInMonth,
    people,
    totalKg: totals.totalSuppliedKg,
    totalMissedDays: totals.totalMissedDays,
    totalShortKg: totals.totalMissedKg,
    bill,
    previousBalance,
    totalDue,
    paid,
    remaining,
    adjustment,
    paymentMethod: record?.paymentMethod,
    status: remaining <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid'
  };
}

/** [1, 3, 4, 5, 9] -> "1, 3-5, 9" */
export function formatDayList(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    let end = start;
    while (sorted[i + 1] === end + 1) end = sorted[++i];
    parts.push(end === start ? `${start}` : end === start + 1 ? `${start}, ${end}` : `${start}–${end}`);
  }
  return parts.join(', ');
}

export function formatKg(kg: number): string {
  return `${Number(kg.toFixed(2))} kg`;
}

export function formatPkr(amount: number): string {
  return `Rs ${new Intl.NumberFormat('en-PK').format(Math.round(amount))}`;
}

/** Short plain-text summary for WhatsApp or the clipboard. */
export function formatMilkReportText(report: MilkReportData, monthLabel: string): string {
  const lines: string[] = [];
  lines.push(`🥛 *Milk Report – ${monthLabel}*`, '');
  lines.push(`Total milk: *${formatKg(report.totalKg)}* @ ${formatPkr(report.rate)}/kg`);
  lines.push(`This month bill: *${formatPkr(report.bill)}*`);
  if (report.previousBalance !== 0) {
    lines.push(`Previous balance: ${formatPkr(report.previousBalance)}`);
    lines.push(`Total due: ${formatPkr(report.totalDue)}`);
  }
  lines.push(`Paid: ${formatPkr(report.paid)}${report.paymentMethod && report.paid > 0 ? ` (${report.paymentMethod})` : ''}`);
  if (report.adjustment !== 0) lines.push(`Adjustment: ${formatPkr(report.adjustment)}`);
  lines.push(report.remaining > 0 ? `*Remaining: ${formatPkr(report.remaining)}*` : '*Fully paid ✅*');

  if (report.people.length > 0) {
    lines.push('', '*Per person*');
    report.people.forEach(person => {
      lines.push(`• ${person.name} (${formatKg(person.quota)}/day): ${formatKg(person.suppliedKg)} = ${formatPkr(person.cost)}`);
      const notes: string[] = [];
      if (person.missed.length > 0) {
        notes.push(`missed ${person.missed.length} day${person.missed.length === 1 ? '' : 's'} (${formatDayList(person.missed)})`);
      }
      person.changed.forEach(group => {
        notes.push(`${formatKg(group.kg)} on ${formatDayList(group.days)}`);
      });
      if (notes.length > 0) lines.push(`   ${notes.join('; ')}`);
    });
  }
  return lines.join('\n');
}
