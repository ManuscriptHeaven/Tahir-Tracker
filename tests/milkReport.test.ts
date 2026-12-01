import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMilkReport, formatDayList, formatMilkReportText } from '../src/utils/milkReport.ts';
import type { MilkConsumer, MilkDailyLog, MilkMonthlyRecord } from '../src/types/index.ts';

const person = (id: string, quota: number): MilkConsumer => ({
  id, name: id, active: true, defaultDailyKg: quota, createdAt: '2026-01-01'
});
const log = (consumerId: string, day: number, status: MilkDailyLog['status'], actualKg: number): MilkDailyLog => {
  const date = `2026-11-${String(day).padStart(2, '0')}`;
  return { id: `${date}_${consumerId}`, consumerId, consumerName: consumerId, date, status, actualKg, ratePerKg: 260 };
};

const people = [person('Saleem', 1), person('Tayyab', 3)];
const logs = [
  log('Saleem', 1, 'missed', 0), log('Saleem', 3, 'missed', 0), log('Saleem', 4, 'missed', 0), log('Saleem', 5, 'missed', 0),
  log('Tayyab', 7, 'custom', 2), log('Tayyab', 8, 'custom', 2), log('Tayyab', 9, 'custom', 5), log('Tayyab', 28, 'missed', 0)
];

test('day list groups consecutive days', () => {
  assert.equal(formatDayList([9, 1, 3, 4, 5, 7, 8]), '1, 3–5, 7–9');
  assert.equal(formatDayList([]), '');
});

test('report lists only the days that differ and matches the bill', () => {
  const report = buildMilkReport(people, logs, [], '2026-11', 260);
  const [saleem, tayyab] = report.people;
  assert.deepEqual(saleem.missed, [1, 3, 4, 5]);
  assert.equal(saleem.suppliedKg, 26);
  assert.deepEqual(tayyab.missed, [28]);
  assert.deepEqual(tayyab.changed, [{ kg: 2, days: [7, 8] }, { kg: 5, days: [9] }]);
  assert.equal(tayyab.suppliedKg, 3 * 26 + 2 + 2 + 5);
  assert.equal(report.totalKg, saleem.suppliedKg + tayyab.suppliedKg);
  assert.equal(report.bill, report.totalKg * 260);
  assert.equal(report.daysInMonth, 30);
});

test('previous balance is shown and remaining adds up', () => {
  const october: MilkMonthlyRecord = {
    id: 'mmr_2026-10', monthYear: '2026-10', totalKg: 10, ratePerKg: 260, totalBill: 2600,
    previousRemaining: 0, totalPayable: 2600, paidAmount: 2200, remainingAmount: 400, status: 'partial'
  } as MilkMonthlyRecord;
  const report = buildMilkReport(people, logs, [october], '2026-11', 260);
  assert.equal(report.previousBalance, 400);
  assert.equal(report.totalDue, report.bill + 400);
  assert.equal(report.remaining, report.totalDue);
  assert.equal(report.adjustment, 0);
  assert.equal(report.status, 'unpaid');

  const text = formatMilkReportText(report, 'November 2026');
  assert.match(text, /Previous balance: Rs 400/);
  assert.match(text, new RegExp(`Remaining: Rs ${new Intl.NumberFormat('en-PK').format(report.remaining)}`));
  assert.match(text, /Saleem \(1 kg\/day\): 26 kg = Rs 6,760/);
  assert.match(text, /missed 4 days \(1, 3–5\)/);
  assert.match(text, /2 kg on 7, 8; 5 kg on 9/);
});

test('paid month says fully paid', () => {
  const report = buildMilkReport([person('Chand', 1)], [], [{
    id: 'x', monthYear: '2026-11', totalKg: 30, ratePerKg: 260, totalBill: 7800, previousRemaining: 0,
    totalPayable: 7800, paidAmount: 7800, remainingAmount: 0, status: 'paid', paymentMethod: 'Cash'
  } as MilkMonthlyRecord], '2026-11', 260);
  assert.equal(report.status, 'paid');
  assert.match(formatMilkReportText(report, 'November 2026'), /Fully paid/);
  assert.doesNotMatch(formatMilkReportText(report, 'November 2026'), /Previous balance/);
});
