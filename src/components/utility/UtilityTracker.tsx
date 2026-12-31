import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowDownLeft, ChevronDown, FileText, MessageCircle, Plus, Users, Zap } from 'lucide-react';
import { db } from '../../db/db';
import { UtilityBill, UtilityPayment } from '../../types';
import { getMonthYearFormatted } from '../../utils/formatters';
import {
  buildUtilityKhata,
  buildUtilityKhataMessage,
  buildUtilityMonthMessage,
  electricityChange,
  UtilityMonth
} from '../../utils/utilityKhata';
import { EmptyState } from '../ui/EmptyState';
import { EMPTY_LIST, financeCard, formatAmount } from '../finance/financeUi';
import { balanceColor, chipClass, Sheet } from '../loan/loanUi';
import { UtilityBillSheet } from './UtilityBillSheet';
import { monthStatus, UtilityMonthActions, UtilityMonthDetail } from './UtilityMonthDetail';
import { UtilityPaymentSheet } from './UtilityPaymentSheet';
import { UtilityPeopleSheet } from './UtilityPeopleSheet';

export type UtilityEntryRequest = { kind: 'utility_bill' | 'utility_people'; nonce: number };

interface UtilityTrackerProps {
  onOpenReport?: () => void;
  /** Set by the bottom + button to open a form straight away. */
  entryRequest?: UtilityEntryRequest | null;
  onEntryHandled?: () => void;
}

const openWhatsApp = (text: string) =>
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');

const MonthRow: React.FC<{ month: UtilityMonth; selected: boolean; onClick: () => void }> = ({ month, selected, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-[#102638]/50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#18E6BE] ${selected ? 'lg:bg-[#102638]' : ''}`}
  >
    <span className="flex-1 min-w-0">
      <span className="block font-semibold text-[15px] text-[#F4F8FB]">{getMonthYearFormatted(month.bill.monthYear).split(' ')[0]}</span>
      <span className="block text-xs text-[#A9BDCC] mt-0.5 tabular-nums">Bill {formatAmount(month.total)}, mile {formatAmount(month.paid)}</span>
    </span>
    <span className="shrink-0 text-right">
      {month.balance !== 0 && <span className={`block font-bold text-base tabular-nums ${balanceColor(month.balance)}`}>{formatAmount(Math.abs(month.balance))}</span>}
      <span className={month.balance === 0 ? 'text-sm font-semibold text-[#A9BDCC]' : 'text-xs text-[#A9BDCC]'}>{monthStatus(month.balance)}</span>
    </span>
  </button>
);

export const UtilityTracker: React.FC<UtilityTrackerProps> = ({ onOpenReport, entryRequest, onEntryHandled }) => {
  const livePersons = useLiveQuery(() => db.utility_persons.toArray());
  const liveBills = useLiveQuery(() => db.utility_bills.toArray());
  const livePayments = useLiveQuery(() => db.utility_payments.toArray());
  const loaded = Boolean(livePersons && liveBills && livePayments);
  const persons = livePersons || EMPTY_LIST;

  const [selectedPersonId, setSelectedPersonId] = useState('');
  const [openBillId, setOpenBillId] = useState<string | null>(null);
  const [expandedYears, setExpandedYears] = useState<number[]>([]);
  const [billForm, setBillForm] = useState<{ bill: UtilityBill | null } | null>(null);
  const [paymentForm, setPaymentForm] = useState<{ billId?: string; payment?: UtilityPayment } | null>(null);
  const [peopleOpen, setPeopleOpen] = useState(false);

  const person = persons.find(p => p.id === selectedPersonId) || persons[0] || null;
  const bills = useMemo(() => (liveBills || []).filter(b => b.personId === person?.id), [liveBills, person?.id]);
  const khata = useMemo(() => buildUtilityKhata(bills, livePayments || []), [bills, livePayments]);
  const years = useMemo(() => {
    const byYear = new Map<number, UtilityMonth[]>();
    for (const m of khata.months) byYear.set(m.bill.year, [...(byYear.get(m.bill.year) || []), m]);
    return [...byYear.entries()];
  }, [khata]);

  const openMonth = khata.months.find(m => m.bill.id === openBillId) || null;
  // Large screens always show a month next to the list.
  const shownMonth = openMonth || khata.months[0] || null;

  // Open a form when asked from the bottom + button (once the data has loaded).
  useEffect(() => {
    if (!entryRequest || !loaded) return;
    if (entryRequest.kind === 'utility_people' || !person) setPeopleOpen(true);
    else setBillForm({ bill: null });
    onEntryHandled?.();
  }, [entryRequest?.nonce, loaded]);

  const handleDelete = async (month: UtilityMonth) => {
    if (!confirm(`${getMonthYearFormatted(month.bill.monthYear)} ka bill delete karein? Is ke mile hue paise ki entries bhi delete ho jayengi.`)) return;
    try {
      for (const p of month.payments) await db.utility_payments.delete(p.id);
      await db.utility_bills.delete(month.bill.id);
      setOpenBillId(null);
    } catch (err) {
      console.error('Failed to delete utility bill:', err);
      alert('Bill delete nahi hua. Dobara koshish karein.');
    }
  };

  const selectPerson = (id: string) => {
    setSelectedPersonId(id);
    setOpenBillId(null);
    setPeopleOpen(false);
  };

  if (!loaded) return null;

  const detail = (month: UtilityMonth) => (
    <UtilityMonthDetail
      personName={person!.name}
      month={month}
      electricityDiff={electricityChange(khata.months, month)}
      onEditPayment={(payment) => setPaymentForm({ payment })}
    />
  );
  const actions = (month: UtilityMonth) => (
    <UtilityMonthActions
      onPay={() => setPaymentForm({ billId: month.bill.id })}
      onWhatsApp={() => openWhatsApp(buildUtilityMonthMessage(person!.name, month, khata))}
      onEdit={() => setBillForm({ bill: month.bill })}
      onDelete={() => handleDelete(month)}
    />
  );
  const paidPercent = khata.total > 0 ? Math.min(100, (khata.paid / khata.total) * 100) : 0;

  return (
    <div className="pb-6 lg:grid lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] lg:gap-6 lg:items-start">
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-2xl font-extrabold text-[#F4F8FB]">Bijli, gas, paani</h2>
          {onOpenReport && khata.months.length > 0 && (
            <button type="button" onClick={onOpenReport} className="min-h-[44px] px-3 -mr-3 text-sm font-semibold text-[#18E6BE] inline-flex items-center gap-1.5">
              <FileText className="w-4 h-4" aria-hidden="true" /> Report
            </button>
          )}
        </div>

        {!person ? (
          <EmptyState
            icon={Zap}
            title="Pehle banda add karein"
            description="Jo aap ke saath bill share karta hai us ka naam likhein. Phir har mahine ka hisaab yahan banega."
            action={{ label: 'Banda add karein', onClick: () => setPeopleOpen(true) }}
          />
        ) : (
          <>
            <div className="flex items-center gap-2 overflow-x-auto">
              {persons.map(p => (
                <button key={p.id} type="button" aria-pressed={p.id === person.id} onClick={() => selectPerson(p.id)} className={chipClass(p.id === person.id)}>{p.name}</button>
              ))}
              <button type="button" onClick={() => setPeopleOpen(true)} className="min-h-[40px] px-3 text-xs font-bold text-[#A9BDCC] inline-flex items-center gap-1.5 whitespace-nowrap">
                <Users className="w-4 h-4" aria-hidden="true" /> Badlein
              </button>
            </div>

            {khata.months.length === 0 ? (
              <EmptyState
                icon={Zap}
                title="Abhi koi bill nahi"
                description={`Bijli, gas aur paani ki raqam likhein. ${person.name} ka hissa app khud nikal legi.`}
                action={{ label: 'Pehla bill likhein', onClick: () => setBillForm({ bill: null }) }}
              />
            ) : (
              <>
                <section aria-label="Kul hisaab">
                  <div className="text-sm text-[#A9BDCC]">
                    {khata.balance > 0 ? `${person.name} se lena hai` : khata.balance < 0 ? `${person.name} ke zyada paise aaye hue hain` : `${person.name} ka hisaab barabar hai`}
                  </div>
                  <div className={`text-[40px] leading-tight font-extrabold tabular-nums ${balanceColor(khata.balance)}`}>
                    {formatAmount(Math.abs(khata.balance))} <span className="text-lg font-bold text-[#A9BDCC]">PKR</span>
                  </div>
                  <div className="h-2.5 mt-3 rounded-full bg-[#102638] overflow-hidden" aria-hidden="true">
                    <div className="h-full rounded-full bg-[#14E6AA]" style={{ width: `${paidPercent}%` }} />
                  </div>
                  <div className="flex justify-between gap-4 mt-2.5 text-sm text-[#A9BDCC]">
                    <span>Mile <span className="font-bold text-[#F4F8FB] tabular-nums">{formatAmount(khata.paid)}</span></span>
                    <span>Kul bill <span className="font-bold text-[#F4F8FB] tabular-nums">{formatAmount(khata.total)}</span></span>
                  </div>
                </section>

                <div className="grid grid-cols-3 gap-2">
                  {([
                    { label: 'Naya bill', icon: Plus, color: 'text-[#F7B733]', onClick: () => setBillForm({ bill: null }) },
                    { label: 'Paise mile', icon: ArrowDownLeft, color: 'text-[#14E6AA]', onClick: () => setPaymentForm({}) },
                    { label: 'WhatsApp', icon: MessageCircle, color: 'text-[#39AFFF]', onClick: () => openWhatsApp(buildUtilityKhataMessage(person.name, khata)) }
                  ]).map(({ label, icon: Icon, color, onClick }) => (
                    <button key={label} type="button" onClick={onClick} className="min-h-[72px] rounded-2xl bg-[#102638] hover:bg-[#16344d] flex flex-col items-center justify-center gap-1.5 text-[13px] font-semibold text-[#F4F8FB]">
                      <Icon className={`w-5 h-5 ${color}`} aria-hidden="true" />{label}
                    </button>
                  ))}
                </div>

                {years.map(([year, months], index) => {
                  const open = index === 0 || expandedYears.includes(year);
                  const yearBalance = months.reduce((sum, m) => sum + m.balance, 0);
                  const summary = yearBalance === 0 ? 'Barabar' : `${formatAmount(Math.abs(yearBalance))} ${yearBalance > 0 ? 'baqi' : 'zyada mile'}`;
                  return (
                    <section key={year} aria-label={String(year)}>
                      {index === 0 ? (
                        <div className="flex items-baseline justify-between px-1 mb-2">
                          <h3 className="font-bold text-[#F4F8FB]">{year}</h3>
                          <span className="text-xs text-[#A9BDCC] tabular-nums">{summary}</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() => setExpandedYears(list => (open ? list.filter(y => y !== year) : [...list, year]))}
                          className="w-full min-h-[44px] flex items-center gap-2 px-1 text-left"
                        >
                          <span className="flex-1 font-bold text-[#F4F8FB]">{year}</span>
                          <span className="text-xs text-[#A9BDCC] tabular-nums">{summary}</span>
                          <ChevronDown className={`w-4 h-4 text-[#A9BDCC] ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                        </button>
                      )}
                      {open && (
                        <div className={`${financeCard} overflow-hidden divide-y divide-[#102638]`}>
                          {months.map(m => <MonthRow key={m.bill.id} month={m} selected={m === shownMonth} onClick={() => setOpenBillId(m.bill.id)} />)}
                        </div>
                      )}
                    </section>
                  );
                })}
              </>
            )}
          </>
        )}
      </div>

      {/* Right side on large screens */}
      {person && shownMonth && (
        <div className={`${financeCard} hidden lg:block p-6 max-w-2xl`}>
          <h3 className="text-xl font-extrabold text-[#F4F8FB] mb-4">{getMonthYearFormatted(shownMonth.bill.monthYear)}</h3>
          {detail(shownMonth)}
          <div className="mt-6">{actions(shownMonth)}</div>
        </div>
      )}

      {/* Sheet on phones */}
      {person && openMonth && (
        <div className="lg:hidden">
          <Sheet title={getMonthYearFormatted(openMonth.bill.monthYear)} subtitle={person.name} onClose={() => setOpenBillId(null)} footer={actions(openMonth)}>
            {detail(openMonth)}
          </Sheet>
        </div>
      )}

      {person && billForm && (
        <UtilityBillSheet
          key={billForm.bill?.id || 'new'}
          person={person}
          bills={bills}
          billToEdit={billForm.bill}
          onClose={() => setBillForm(null)}
          onSaved={(id) => { setBillForm(null); setOpenBillId(id); }}
          onEditExisting={(bill) => setBillForm({ bill })}
        />
      )}
      {person && paymentForm && (
        <UtilityPaymentSheet person={person} months={khata.months} billId={paymentForm.billId} payment={paymentForm.payment} onClose={() => setPaymentForm(null)} />
      )}
      {peopleOpen && <UtilityPeopleSheet persons={persons} onClose={() => setPeopleOpen(false)} onSelect={selectPerson} />}
    </div>
  );
};
