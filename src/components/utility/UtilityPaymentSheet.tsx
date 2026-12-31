import React, { useState } from 'react';
import { db } from '../../db/db';
import { UtilityPayment, UtilityPerson } from '../../types';
import { getTodayLocalDateStr } from '../../utils/dateTime';
import { formatCurrency, getMonthYearFormatted } from '../../utils/formatters';
import { UtilityMonth } from '../../utils/utilityKhata';
import { formatAmount } from '../finance/financeUi';
import { AmountInput, chipClass, FieldLabel, inputClass, primaryButton, Sheet } from '../loan/loanUi';

interface UtilityPaymentSheetProps {
  person: UtilityPerson;
  /** Newest first. */
  months: UtilityMonth[];
  /** Month to start on; without it the newest unpaid month is picked. */
  billId?: string;
  payment?: UtilityPayment;
  onClose: () => void;
}

export const UtilityPaymentSheet: React.FC<UtilityPaymentSheetProps> = ({ person, months, billId, payment, onClose }) => {
  const unpaid = months.filter(m => m.balance > 0);
  const [selectedId, setSelectedId] = useState(() => payment?.utilityBillId || billId || (unpaid[0] || months[0])?.bill.id || '');
  const [amount, setAmount] = useState(payment ? String(payment.amount) : '');
  const [date, setDate] = useState(payment?.paymentDate || getTodayLocalDateStr());
  const [note, setNote] = useState(payment?.note || '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selected = months.find(m => m.bill.id === selectedId);
  // Choosing a month only matters when the payment was not opened from one.
  const choices = payment || billId ? [] : (unpaid.length > 0 ? unpaid : months).slice(0, 6);
  const monthly = person.monthlyExpectedContribution || 0;
  const suggestions = payment ? [] : [
    ...(selected && selected.balance > 0 ? [{ label: `Poora baqi ${formatAmount(selected.balance)}`, value: selected.balance }] : []),
    ...(monthly > 0 && monthly !== selected?.balance ? [{ label: formatAmount(monthly), value: monthly }] : [])
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError('Raqam likhein.');
      return;
    }
    if (!selected || !date) {
      setError(selected ? 'Tareekh chunein.' : 'Mahina chunein.');
      return;
    }
    const now = new Date().toISOString();
    setSaving(true);
    try {
      const fields = { paymentDate: date, amount: value, note: note.trim() || undefined, updatedAt: now };
      if (payment) {
        await db.utility_payments.update(payment.id, fields);
      } else {
        await db.utility_payments.add({
          id: `pay_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          utilityBillId: selected.bill.id,
          personId: person.id,
          createdAt: now,
          ...fields
        });
      }
      onClose();
    } catch (err) {
      console.error('Failed to save utility payment:', err);
      setError('Save nahi hua. Dobara koshish karein.');
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!payment || !confirm(`${formatCurrency(payment.amount)} wali entry delete karein?`)) return;
    try {
      await db.utility_payments.delete(payment.id);
      onClose();
    } catch (err) {
      console.error('Failed to delete utility payment:', err);
      setError('Delete nahi hua. Dobara koshish karein.');
    }
  };

  return (
    <Sheet
      title={payment ? 'Payment badlein' : 'Paise mile'}
      subtitle={`${person.name}${selected ? `, ${getMonthYearFormatted(selected.bill.monthYear)} ka bill` : ''}`}
      onClose={onClose}
      footer={
        <>
          {error && <p role="alert" className="text-sm font-semibold text-[#FF8296] mb-2">{error}</p>}
          <button type="submit" form="utility-payment-form" disabled={saving} className={`${primaryButton} disabled:opacity-40`}>Save</button>
          {payment && <button type="button" onClick={handleDelete} className="w-full min-h-[44px] mt-1 rounded-2xl text-sm font-semibold text-[#FF8296] hover:bg-[#102638]">Delete</button>}
        </>
      }
    >
      <form id="utility-payment-form" onSubmit={handleSubmit} noValidate className="space-y-5">
        <div>
          <AmountInput value={amount} onChange={(v) => { setAmount(v); setError(null); }} autoFocus={!payment} />
          {suggestions.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-3">
              {suggestions.map(s => <button key={s.label} type="button" onClick={() => setAmount(String(s.value))} className={chipClass(amount === String(s.value))}>{s.label}</button>)}
            </div>
          )}
        </div>
        {choices.length > 1 && (
          <div>
            <FieldLabel>Kis mahine ke?</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {choices.map(m => (
                <button key={m.bill.id} type="button" aria-pressed={m.bill.id === selectedId} onClick={() => setSelectedId(m.bill.id)} className={chipClass(m.bill.id === selectedId)}>
                  {getMonthYearFormatted(m.bill.monthYear)}
                </button>
              ))}
            </div>
          </div>
        )}
        <div>
          <FieldLabel htmlFor="utility-pay-date">Tareekh</FieldLabel>
          <input id="utility-pay-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        </div>
        <div>
          <FieldLabel htmlFor="utility-pay-note">Note</FieldLabel>
          <input id="utility-pay-note" type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="JazzCash, cash" className={inputClass} />
        </div>
      </form>
    </Sheet>
  );
};
