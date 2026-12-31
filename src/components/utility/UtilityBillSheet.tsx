import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Droplets, Flame, Zap } from 'lucide-react';
import { db } from '../../db/db';
import { UtilityBill, UtilityPayment, UtilityPerson } from '../../types';
import { addMonthsLocalDate, getCurrentMonthYearStr, getTodayLocalDateStr } from '../../utils/dateTime';
import { getMonthYearFormatted } from '../../utils/formatters';
import { calculateGasWaterShare, calculateSaleemTotalBill } from '../../utils/utilityCalculations';
import { hasCustomTotal, suggestBillMonth, suggestWaterBill } from '../../utils/utilityKhata';
import { formatAmount } from '../finance/financeUi';
import { chipClass, FieldLabel, inputClass, primaryButton, Sheet } from '../loan/loanUi';

interface UtilityBillSheetProps {
  person: UtilityPerson;
  /** This person's bills. */
  bills: UtilityBill[];
  billToEdit: UtilityBill | null;
  onClose: () => void;
  onSaved: (billId: string) => void;
  onEditExisting: (bill: UtilityBill) => void;
}

const toNumber = (value: string) => (value.trim() === '' ? 0 : Number(value));

/** Mounted fresh each time it opens, so a background sync never resets what is being typed. */
export const UtilityBillSheet: React.FC<UtilityBillSheetProps> = ({ person, bills, billToEdit, onClose, onSaved, onEditExisting }) => {
  const monthly = person.monthlyExpectedContribution || 0;
  const [monthYear, setMonthYear] = useState(() => billToEdit?.monthYear || suggestBillMonth(bills, getCurrentMonthYearStr()));
  const [electricity, setElectricity] = useState(billToEdit ? String(billToEdit.electricity) : '');
  const [gas, setGas] = useState(billToEdit ? String(billToEdit.gas) : '');
  const [water, setWater] = useState(() => String(billToEdit ? billToEdit.water : suggestWaterBill(bills)));
  const [customTotal, setCustomTotal] = useState(billToEdit && hasCustomTotal(billToEdit) ? String(billToEdit.totalBill) : '');
  const [notes, setNotes] = useState(billToEdit?.notes || '');
  const [showMore, setShowMore] = useState(Boolean(billToEdit && (billToEdit.notes || hasCustomTotal(billToEdit))));
  const [received, setReceived] = useState<'monthly' | 'none' | 'other'>(monthly > 0 ? 'monthly' : 'none');
  const [otherAmount, setOtherAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const elec = toNumber(electricity);
  const gasNum = toNumber(gas);
  const waterNum = toNumber(water);
  const share = calculateGasWaterShare(gasNum, waterNum);
  const isCustom = customTotal.trim() !== '';
  const total = isCustom ? toNumber(customTotal) : calculateSaleemTotalBill(elec, gasNum, waterNum);
  const clash = bills.find(b => b.monthYear === monthYear && b.id !== billToEdit?.id) || null;

  const changeMonth = (step: number) => {
    setMonthYear(m => addMonthsLocalDate(m, step));
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (clash || saving) return;
    if ([elec, gasNum, waterNum, total].some(n => !Number.isFinite(n) || n < 0)) {
      setError('Raqam theek likhein.');
      return;
    }
    if (total <= 0) {
      setError('Kam az kam ek bill ki raqam likhein.');
      return;
    }
    const firstPayment = billToEdit || received === 'none' ? 0 : received === 'monthly' ? monthly : toNumber(otherAmount);
    if (!billToEdit && received === 'other' && !(firstPayment > 0)) {
      setError('Jitne paise mile woh likhein.');
      return;
    }

    const now = new Date().toISOString();
    const [year, month] = monthYear.split('-').map(Number);
    // A hand-typed total that was not touched keeps its saved share.
    const savedShare = isCustom && billToEdit && total === billToEdit.totalBill && elec === billToEdit.electricity
      ? billToEdit.saleemWaterGasShare
      : null;
    const fields = {
      personId: person.id,
      month,
      year,
      monthYear,
      electricity: elec,
      gas: gasNum,
      water: waterNum,
      saleemWaterGasShare: savedShare ?? (isCustom ? Math.max(0, total - elec) : share),
      totalBill: total,
      notes: notes.trim() || undefined,
      updatedAt: now
    };

    setSaving(true);
    try {
      let id = billToEdit?.id;
      if (id) {
        await db.utility_bills.update(id, fields);
      } else {
        // A bill moved to another month keeps its old id, so that id may already be in use.
        id = `ub_${monthYear}_${person.id}`;
        if (await db.utility_bills.get(id)) id = `${id}_${Date.now()}`;
        const bill: UtilityBill = { id, ...fields, expectedContribution: monthly, createdAt: now };
        const today = getTodayLocalDateStr();
        const usualDate = `${monthYear}-10`;
        const payment: UtilityPayment | null = firstPayment > 0 ? {
          id: `pay_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          utilityBillId: id,
          personId: person.id,
          paymentDate: usualDate < today ? usualDate : today,
          amount: firstPayment,
          note: received === 'monthly' ? 'Default Monthly Contribution' : undefined,
          createdAt: now,
          updatedAt: now
        } : null;
        await db.utility_bills.add(bill);
        if (payment) await db.utility_payments.add(payment);
      }
      onSaved(id);
    } catch (err) {
      console.error('Failed to save utility bill:', err);
      setError('Bill save nahi hua. Dobara koshish karein.');
      setSaving(false);
    }
  };

  return (
    <Sheet
      title={billToEdit ? 'Bill badlein' : 'Naya bill'}
      subtitle={person.name}
      onClose={onClose}
      footer={
        <>
          {error && <p role="alert" className="text-sm font-semibold text-[#FF8296] mb-2">{error}</p>}
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <span className="text-sm text-[#A9BDCC]">{person.name} ka bill</span>
            <span className="text-xl font-extrabold tabular-nums text-[#F4F8FB]">{formatAmount(Number.isFinite(total) ? total : 0)} <span className="text-sm text-[#A9BDCC]">PKR</span></span>
          </div>
          <button type="submit" form="utility-bill-form" disabled={Boolean(clash) || saving} className={`${primaryButton} disabled:opacity-40`}>Save</button>
        </>
      }
    >
      <form id="utility-bill-form" onSubmit={handleSubmit} noValidate className="space-y-5">
        <div>
          <div className="flex items-center justify-between rounded-2xl bg-[#071724] p-1">
            <button type="button" onClick={() => changeMonth(-1)} aria-label="Pichla mahina" className="w-12 h-12 flex items-center justify-center rounded-xl text-[#A9BDCC] hover:bg-[#102638]"><ChevronLeft className="w-5 h-5" /></button>
            <span aria-live="polite" className="font-bold text-[#F4F8FB]">{getMonthYearFormatted(monthYear)}</span>
            <button type="button" onClick={() => changeMonth(1)} aria-label="Agla mahina" className="w-12 h-12 flex items-center justify-center rounded-xl text-[#A9BDCC] hover:bg-[#102638]"><ChevronRight className="w-5 h-5" /></button>
          </div>
          {clash && (
            <div role="alert" className="mt-2 flex items-center justify-between gap-3 text-sm text-[#F7B733]">
              <span>Is mahine ka bill pehle se likha hai.</span>
              <button type="button" onClick={() => onEditExisting(clash)} className="min-h-[44px] px-2 font-bold text-[#18E6BE] whitespace-nowrap">Usay badlein</button>
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[#071724] divide-y divide-[#102638]">
          {([
            { id: 'electricity', label: 'Bijli', hint: 'Poora bill', icon: Zap, color: 'text-[#F7B733]', value: electricity, set: setElectricity },
            { id: 'gas', label: 'Gas', hint: 'Teesra hissa', icon: Flame, color: 'text-[#FF8296]', value: gas, set: setGas },
            { id: 'water', label: 'Paani', hint: 'Teesra hissa', icon: Droplets, color: 'text-[#39AFFF]', value: water, set: setWater }
          ]).map(({ id, label, hint, icon: Icon, color, value, set }) => (
            <label key={id} className="flex items-center gap-3 px-4 py-2.5">
              <Icon className={`w-5 h-5 shrink-0 ${color}`} aria-hidden="true" />
              <span className="flex-1">
                <span className="block text-sm font-semibold text-[#F4F8FB]">{label}</span>
                <span className="block text-xs text-[#A9BDCC]">{hint}</span>
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={value}
                onChange={(e) => { set(e.target.value); setError(null); }}
                placeholder="0"
                aria-label={label}
                autoFocus={id === 'electricity' && !billToEdit}
                className="w-32 bg-transparent border-b-2 border-[#1D3A50] focus:border-[#18E6BE] focus:outline-none text-right text-2xl font-extrabold tabular-nums text-[#F4F8FB] placeholder-[#2A4A60] [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              />
            </label>
          ))}
        </div>

        {!billToEdit && (
          <div>
            <FieldLabel>{person.name} ne kitne diye?</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {monthly > 0 && <button type="button" aria-pressed={received === 'monthly'} onClick={() => setReceived('monthly')} className={chipClass(received === 'monthly')}>{formatAmount(monthly)} mil gaye</button>}
              <button type="button" aria-pressed={received === 'none'} onClick={() => setReceived('none')} className={chipClass(received === 'none')}>Abhi nahi mile</button>
              <button type="button" aria-pressed={received === 'other'} onClick={() => setReceived('other')} className={chipClass(received === 'other')}>Doosri raqam</button>
            </div>
            {received === 'other' && (
              <input type="number" inputMode="decimal" min="0" step="any" autoFocus value={otherAmount} onChange={(e) => setOtherAmount(e.target.value)} placeholder="Raqam" aria-label="Mili hui raqam" className={`${inputClass} mt-2`} />
            )}
          </div>
        )}

        <div>
          <button type="button" onClick={() => setShowMore(s => !s)} aria-expanded={showMore} className="w-full min-h-[44px] flex items-center justify-between text-sm font-semibold text-[#A9BDCC]">
            <span>Hissa khud likhein, note</span>
            <ChevronDown className={`w-4 h-4 ${showMore ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {showMore && (
            <div className="space-y-4 pt-2">
              <div>
                <FieldLabel htmlFor="utility-custom">{person.name} ka bill (khali chhorein to khud hisaab hoga)</FieldLabel>
                <input id="utility-custom" type="number" inputMode="decimal" min="0" step="any" value={customTotal} onChange={(e) => setCustomTotal(e.target.value)} placeholder={formatAmount(calculateSaleemTotalBill(elec, gasNum, waterNum) || 0)} className={inputClass} />
              </div>
              <div>
                <FieldLabel htmlFor="utility-note">Note</FieldLabel>
                <input id="utility-note" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
              </div>
            </div>
          )}
        </div>
      </form>
    </Sheet>
  );
};
