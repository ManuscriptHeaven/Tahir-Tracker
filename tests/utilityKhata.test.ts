import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  buildUtilityKhata, buildUtilityKhataMessage, buildUtilityMonthMessage, electricityChange,
  hasCustomTotal, suggestBillMonth, suggestWaterBill
} from '../src/utils/utilityKhata.ts';

const bill = (monthYear: string, electricity: number, gas: number, water: number, totalBill = electricity + (gas + water) / 3): any => ({
  id: `b_${monthYear}`, personId: 's', monthYear, year: Number(monthYear.slice(0, 4)), month: Number(monthYear.slice(5)),
  electricity, gas, water, saleemWaterGasShare: (gas + water) / 3, totalBill, expectedContribution: 9500
});
const pay = (id: string, monthYear: string, amount: number, paymentDate = `${monthYear}-10`): any =>
  ({ id, utilityBillId: `b_${monthYear}`, personId: 's', amount, paymentDate });

describe('utilityKhata', () => {
  const bills = [bill('2026-10', 9000, 3000, 1500), bill('2026-12', 12000, 3000, 1800), bill('2026-11', 8000, 3000, 1500)];
  const payments = [pay('1', '2026-10', 9500), pay('2', '2026-11', 9500), pay('4', '2026-11', 500, '2026-11-02'), pay('3', '2026-09', 700)];
  const khata = buildUtilityKhata(bills, payments);

  it('lists months newest first and keeps the total equal to the sum of the months', () => {
    assert.deepStrictEqual(khata.months.map(m => m.bill.monthYear), ['2026-12', '2026-11', '2026-10']);
    assert.deepStrictEqual(khata.months.map(m => m.balance), [13600, -500, 1000]);
    assert.strictEqual(khata.balance, 14100);
    assert.strictEqual(khata.paid, 19500);
    assert.deepStrictEqual(khata.months[1].payments.map(p => p.id), ['4', '2']);
  });

  it('suggests the month and water amount for a new bill', () => {
    assert.strictEqual(suggestBillMonth(bills, '2027-01'), '2027-01');
    assert.strictEqual(suggestBillMonth(bills, '2026-12'), '2027-01');
    assert.strictEqual(suggestWaterBill(bills), 1800);
    assert.strictEqual(suggestWaterBill([]), 1550);
  });

  it('compares electricity only with the month directly before', () => {
    assert.strictEqual(electricityChange(khata.months, khata.months[0]), 4000);
    assert.strictEqual(electricityChange(khata.months, khata.months[2]), null);
  });

  it('spots a share typed by hand, ignoring rounding', () => {
    assert.strictEqual(hasCustomTotal(bill('2026-01', 0, 0, 1550, 517)), false);
    assert.strictEqual(hasCustomTotal(bill('2026-01', 9000, 0, 1550, 5000)), true);
  });

  it('writes WhatsApp text with the month and overall balance', () => {
    const month = buildUtilityMonthMessage('Saleem', khata.months[1], khata);
    assert.match(month, /Is mahine ka zyada mile: 500 PKR/);
    assert.match(month, /Sab mahine mila kar baqi: 14,100 PKR/);
    const all = buildUtilityKhataMessage('Saleem', khata);
    assert.ok(all.indexOf('October') < all.indexOf('December'));
    assert.match(all, /\*Kul baqi: 14,100 PKR\*/);
  });
});
