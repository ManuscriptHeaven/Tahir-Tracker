import React, { useState, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { MilkConsumer, MilkDailyLog, MilkMonthlyRecord } from '../../types';
import { 
  formatCurrency, 
  formatDate,
  getDaysInMonth, 
  getMonthYearFormatted 
} from '../../utils/formatters';
import { getTodayLocalDateStr } from '../../utils/dateTime';
import { calculateMilkMonth, getMilkStartDate, getMilkRemainingAmount, isMilkDayActive, isValidMilkStartDate } from '../../utils/milkCalculations';
import { 
  Milk, 
  Plus, 
  FileText, 
  Settings2, 
  Check, 
  X as XIcon, 
  CheckCheck,
  Edit2,
  Trash2,
  Calendar,
  ChevronRight,
  CreditCard,
  CheckCircle2,
  Wallet,
  MessageSquare
} from 'lucide-react';
import { PageHeader } from '../ui/PageHeader';
import { MetricCard } from '../ui/MetricCard';
import { MilkDayRow, MilkPersonEntry, getMilkDayState, statusForKg } from './MilkEntryUi';

interface MilkTrackerProps {
  selectedMonth: string; // YYYY-MM
  onOpenReport?: () => void;
}

export const MilkTracker: React.FC<MilkTrackerProps> = ({
  selectedMonth,
  onOpenReport
}) => {
  const consumers = useLiveQuery(() => db.milk_consumers.filter(c => c.active).toArray()) || [];
  const logs = useLiveQuery(
    () => db.milk_logs.filter(l => l.date.startsWith(selectedMonth)).toArray(),
    [selectedMonth]
  ) || [];
  const settingsList = useLiveQuery(() => db.settings.toArray());
  const currentSettings = settingsList?.[0];
  const ratePerKg = currentSettings?.milkDefaultRate || 260;

  // Monthly records query for selectedMonth and previous month
  const monthlyRecords = useLiveQuery(() => db.milk_monthly_records.toArray()) || [];
  const currentMonthRecord = monthlyRecords.find(r => r.monthYear === selectedMonth);
  const [curY, curM] = selectedMonth.split('-').map(Number);
  const prevDate = new Date(curY, curM - 2, 1);
  const prevMonthStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  // Local states
  const [isConsumersModalOpen, setIsConsumersModalOpen] = useState(false);
  const [isRateModalOpen, setIsRateModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [newRateInput, setNewRateInput] = useState(ratePerKg.toString());

  // Payment form state
  const [paymentForm, setPaymentForm] = useState({
    paidAmount: '',
    previousRemaining: '0',
    remainingAmount: '',
    paymentDate: getTodayLocalDateStr(),
    paymentMethod: 'Cash' as 'Cash' | 'Easypaisa' | 'JazzCash' | 'Bank Transfer',
    notes: ''
  });

  // Consumer management state
  const [newConsumerName, setNewConsumerName] = useState('');
  const [newConsumerQuota, setNewConsumerQuota] = useState('1');
  const [newConsumerStartDate, setNewConsumerStartDate] = useState('');
  const [isSavingConsumer, setIsSavingConsumer] = useState(false);
  const [consumerSaveError, setConsumerSaveError] = useState('');
  const [editingConsumer, setEditingConsumer] = useState<MilkConsumer | null>(null);

  // Day Delivery Modal State (Safe Sheet to edit specific date)
  const [selectedDayForEdit, setSelectedDayForEdit] = useState<{
    day: number;
    dateStr: string;
    dayOfWeek: string;
  } | null>(null);

  useEffect(() => {
    setNewConsumerStartDate('');
    setEditingConsumer(null);
    setNewConsumerName('');
    setNewConsumerQuota('1');
    setIsConsumersModalOpen(false);
    setSelectedDayForEdit(null);
  }, [selectedMonth]);

  // Days for the selected month
  const monthDays = getDaysInMonth(selectedMonth);

  // Quick lookup map: `${dateStr}_${consumerId}` -> MilkDailyLog
  const logMap = new Map<string, MilkDailyLog>();
  logs.forEach(log => {
    logMap.set(`${log.date}_${log.consumerId}`, log);
  });

  // Open day delivery sheet for a specific day
  const handleOpenDayModal = (day: { day: number; dateStr: string; dayOfWeek: string }) => {
    setSelectedDayForEdit(day);
  };

  // Save a typed / stepped amount: 0 = missed, quota = supplied, other = custom
  const handleSetKg = async (dateStr: string, consumer: MilkConsumer, kg: number) => {
    if (!isMilkDayActive(consumer, dateStr)) return;
    const safeKg = Math.max(0, Number(kg) || 0);
    await db.milk_logs.put({
      id: `${dateStr}_${consumer.id}`,
      date: dateStr,
      consumerId: consumer.id,
      consumerName: consumer.name,
      status: statusForKg(consumer, safeKg),
      actualKg: safeKg,
      ratePerKg: Number(ratePerKg)
    });
  };

  // Mark all consumers as supplied for the open day
  const handleMarkDayAllSupplied = async (dateStr: string) => {
    for (const c of consumers) {
      if (!isMilkDayActive(c, dateStr)) continue;
      const key = `${dateStr}_${c.id}`;
      await db.milk_logs.put({
        id: key,
        date: dateStr,
        consumerId: c.id,
        consumerName: c.name,
        status: 'supplied',
        actualKg: c.defaultDailyKg,
        ratePerKg: ratePerKg
      });
    }
  };

  // Mark today supplied
  const handleMarkTodayAllSupplied = async () => {
    const today = getTodayLocalDateStr();
    for (const c of consumers) {
      if (!isMilkDayActive(c, today)) continue;
      const key = `${today}_${c.id}`;
      await db.milk_logs.put({
        id: key,
        date: today,
        consumerId: c.id,
        consumerName: c.name,
        status: 'supplied',
        actualKg: c.defaultDailyKg,
        ratePerKg: ratePerKg
      });
    }
  };

  // Bulk fill month
  const handleMarkEntireMonthSupplied = async () => {
    if (!confirm(`Do you want to initialize all remaining days in ${getMonthYearFormatted(selectedMonth)} as Supplied?`)) {
      return;
    }

    const entries: MilkDailyLog[] = [];
    for (const d of monthDays) {
      for (const c of consumers) {
        if (!isMilkDayActive(c, d.dateStr)) continue;
        const key = `${d.dateStr}_${c.id}`;
        if (!logMap.has(key)) {
          entries.push({
            id: key,
            date: d.dateStr,
            consumerId: c.id,
            consumerName: c.name,
            status: 'supplied',
            actualKg: c.defaultDailyKg,
            ratePerKg: ratePerKg
          });
        }
      }
    }
    if (entries.length > 0) {
      await db.milk_logs.bulkPut(entries);
    }
  };

  // Add / Edit Consumer
  const handleSaveConsumer = async (e: React.FormEvent) => {
    e.preventDefault();
    const quota = parseFloat(newConsumerQuota);
    if (!newConsumerName.trim() || isNaN(quota) || quota <= 0) {
      alert('Please enter valid consumer name and daily quota');
      return;
    }

    const startDate = newConsumerStartDate || `${selectedMonth}-01`;
    if (!isValidMilkStartDate(startDate, selectedMonth)) {
      setConsumerSaveError('Choose a valid start date within the selected month.');
      return;
    }
    setIsSavingConsumer(true);
    setConsumerSaveError('');
    try {
      const now = new Date().toISOString();
      await db.transaction('rw', db.milk_consumers, db.milk_logs, db.milk_monthly_records, async () => {
        if (editingConsumer) {
          const latest = await db.milk_consumers.get(editingConsumer.id);
          if (!latest) throw new Error('Person no longer exists. Reopen Manage People.');
          await db.milk_consumers.update(latest.id, {
            name: newConsumerName.trim(), defaultDailyKg: quota,
            monthlyStartDates: { ...latest.monthlyStartDates, [selectedMonth]: startDate },
            updatedAt: now
          });
        } else {
          const newC: MilkConsumer = {
            id: `c_${crypto.randomUUID()}`, name: newConsumerName.trim(),
            defaultDailyKg: quota, active: true, createdAt: now, updatedAt: now,
            monthlyStartDates: { [selectedMonth]: startDate }
          };
          await db.milk_consumers.add(newC);
        }
        // Keep an existing settlement snapshot current without changing payments or arrears.
        const record = await db.milk_monthly_records.where('monthYear').equals(selectedMonth).first();
        if (record) {
          const people = await db.milk_consumers.filter(c => c.active).toArray();
          const monthLogs = await db.milk_logs.filter(l => l.date.startsWith(selectedMonth)).toArray();
          const totals = calculateMilkMonth(people, monthLogs, selectedMonth, ratePerKg);
          const previous = Number(record.previousRemaining || 0);
          const remaining = getMilkRemainingAmount(record, totals.totalMonthlyAmount, previous);
          await db.milk_monthly_records.update(record.id, {
            totalKg: totals.totalSuppliedKg, ratePerKg, totalBill: totals.totalMonthlyAmount,
            totalPayable: totals.totalMonthlyAmount + previous, remainingAmount: remaining,
            status: remaining <= 0 ? 'paid' : Number(record.paidAmount) > 0 ? 'partial' : 'unpaid',
            updatedAt: now
          });
        }
      });
      setEditingConsumer(null);
      setNewConsumerName('');
      setNewConsumerQuota('1');
      setNewConsumerStartDate('');
    } catch (error) {
      setConsumerSaveError(error instanceof Error ? error.message : 'Could not save. Please retry.');
    } finally {
      setIsSavingConsumer(false);
    }
  };

  const handleEditConsumer = (consumer: MilkConsumer) => {
    setEditingConsumer(consumer);
    setNewConsumerName(consumer.name);
    setNewConsumerQuota(consumer.defaultDailyKg.toString());
    setNewConsumerStartDate(getMilkStartDate(consumer, selectedMonth));
    setConsumerSaveError('');
    setIsConsumersModalOpen(true);
  };

  const handleDeleteConsumer = async (id: string) => {
    if (!confirm('Are you sure you want to remove this person from active tracking?')) return;
    await db.milk_consumers.update(id, { active: false, updatedAt: new Date().toISOString() });
  };

  // Update Rate
  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    const rate = parseFloat(newRateInput);
    if (isNaN(rate) || rate <= 0) {
      alert('Please enter a valid rate');
      return;
    }

    if (currentSettings?.id) {
      await db.settings.update(currentSettings.id, { milkDefaultRate: rate });
    } else {
      await db.settings.add({
        currency: 'PKR',
        milkDefaultRate: rate,
        rentDueDayDefault: 10,
        theme: 'dark'
      });
    }
    setIsRateModalOpen(false);
  };

  // Shared with reports and dashboard so start dates affect every monthly total.
  const { consumerStats, totalSuppliedKg, totalMissedKg, totalMissedDays, totalMonthlyAmount } =
    calculateMilkMonth(consumers, logs, selectedMonth, ratePerKg);

  // Previous remaining balance: searches for latest prior month record chronologically
  const latestPriorRecord = monthlyRecords
    .filter(r => r.monthYear < selectedMonth)
    .sort((a, b) => b.monthYear.localeCompare(a.monthYear))[0];

  const previousRemaining = currentMonthRecord?.previousRemaining !== undefined
    ? Number(currentMonthRecord.previousRemaining)
    : (latestPriorRecord ? Number(latestPriorRecord.remainingAmount || 0) : 0);

  const totalPayable = totalMonthlyAmount + previousRemaining;
  const paidAmount = currentMonthRecord ? Number(currentMonthRecord.paidAmount || 0) : 0;
  const remainingAmount = getMilkRemainingAmount(currentMonthRecord, totalMonthlyAmount, previousRemaining);
  const paymentStatus: 'paid' | 'partial' | 'unpaid' = remainingAmount <= 0
    ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';

  const handleOpenPaymentModal = () => {
    setPaymentForm({
      paidAmount: currentMonthRecord ? String(currentMonthRecord.paidAmount) : '',
      previousRemaining: String(previousRemaining),
      remainingAmount: String(remainingAmount),
      paymentDate: currentMonthRecord?.paymentDate || getTodayLocalDateStr(),
      paymentMethod: (currentMonthRecord?.paymentMethod as any) || 'Cash',
      notes: currentMonthRecord?.notes || ''
    });
    setIsPaymentModalOpen(true);
  };

  const handlePaidAmountChange = (newPaidStr: string) => {
    const paidVal = parseFloat(newPaidStr) || 0;
    const prevRem = parseFloat(paymentForm.previousRemaining) || 0;
    const due = totalMonthlyAmount + prevRem;
    const rem = Math.max(0, due - paidVal);
    setPaymentForm(prev => ({
      ...prev,
      paidAmount: newPaidStr,
      remainingAmount: String(rem)
    }));
  };

  const handlePrevRemainingChange = (newPrevStr: string) => {
    const prevRem = parseFloat(newPrevStr) || 0;
    const paidVal = parseFloat(paymentForm.paidAmount) || 0;
    const due = totalMonthlyAmount + prevRem;
    const rem = Math.max(0, due - paidVal);
    setPaymentForm(prev => ({
      ...prev,
      previousRemaining: newPrevStr,
      remainingAmount: String(rem)
    }));
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const paid = parseFloat(paymentForm.paidAmount) || 0;
    const prevRem = parseFloat(paymentForm.previousRemaining) || 0;
    const rem = parseFloat(paymentForm.remainingAmount);
    const calculatedRem = !isNaN(rem) ? rem : Math.max(0, (totalMonthlyAmount + prevRem) - paid);
    const status: 'paid' | 'partial' | 'unpaid' = calculatedRem <= 0 && (paid > 0 || (totalMonthlyAmount + prevRem) === 0)
      ? 'paid'
      : paid > 0
      ? 'partial'
      : 'unpaid';

    const recordToSave: MilkMonthlyRecord = {
      id: currentMonthRecord?.id || `mmr_${selectedMonth}_${Date.now()}`,
      monthYear: selectedMonth,
      totalKg: totalSuppliedKg,
      ratePerKg,
      totalBill: totalMonthlyAmount,
      previousRemaining: prevRem,
      totalPayable: totalMonthlyAmount + prevRem,
      paidAmount: paid,
      remainingAmount: calculatedRem,
      status,
      paymentDate: paymentForm.paymentDate,
      paymentMethod: paymentForm.paymentMethod,
      notes: paymentForm.notes.trim(),
      updatedAt: new Date().toISOString()
    };

    await db.milk_monthly_records.put(recordToSave);
    setIsPaymentModalOpen(false);
  };

  const handleMarkAsFullyPaid = async () => {
    const recordToSave: MilkMonthlyRecord = {
      id: currentMonthRecord?.id || `mmr_${selectedMonth}_${Date.now()}`,
      monthYear: selectedMonth,
      totalKg: totalSuppliedKg,
      ratePerKg,
      totalBill: totalMonthlyAmount,
      previousRemaining,
      totalPayable,
      paidAmount: totalPayable,
      remainingAmount: 0,
      status: 'paid',
      paymentDate: getTodayLocalDateStr(),
      paymentMethod: currentMonthRecord?.paymentMethod || 'Cash',
      notes: currentMonthRecord?.notes || 'Paid in full',
      updatedAt: new Date().toISOString()
    };
    await db.milk_monthly_records.put(recordToSave);
  };

  const handleSendWhatsAppReceipt = () => {
    const monthName = getMonthYearFormatted(selectedMonth);
    const msg = `Assalam-o-Alaikum,\n\nMilk Delivery Account (${monthName}):\n• Total Milk: ${totalSuppliedKg} KG (@ ${ratePerKg} PKR/kg)\n• Monthly Bill: ${formatCurrency(totalMonthlyAmount)}\n${previousRemaining > 0 ? `• Previous Arrears: ${formatCurrency(previousRemaining)}\n• Total Due: ${formatCurrency(totalPayable)}\n` : ''}• Paid: ${formatCurrency(paidAmount)}${currentMonthRecord?.paymentMethod ? ` (${currentMonthRecord.paymentMethod})` : ''}\n• Remaining Balance: ${formatCurrency(remainingAmount)}\n• Status: ${paymentStatus === 'paid' ? 'Paid / Settled ✅' : paymentStatus === 'partial' ? 'Partial Payment ⚠️' : 'Unpaid ⏳'}\n\nShukriya!`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
  };

  // Today's date helper
  const todayStr = getTodayLocalDateStr();
  const isTodayInSelectedMonth = todayStr.startsWith(selectedMonth);

  return (
    <div className="space-y-6 pb-16">
      {/* 1. PAGE HEADER */}
      <PageHeader
        icon={Milk}
        title="Doodh (Milk)"
        subtitle="Roz ka doodh, kam/zyada aur mahine ka bill"
        primaryAction={{
          label: currentMonthRecord ? "Payment update" : "Payment likhein",
          onClick: handleOpenPaymentModal
        }}
        secondaryAction={{
          label: `Rate ${ratePerKg}/kg`,
          icon: Settings2,
          onClick: () => {
            setNewRateInput(ratePerKg.toString());
            setIsRateModalOpen(true);
          }
        }}
      >
        <button
          onClick={() => setIsConsumersModalOpen(true)}
          className="px-3.5 py-2 rounded-xl bg-[#102638] hover:bg-[#16344d] text-cyan-300 font-semibold text-xs flex items-center gap-1.5 transition-all border border-cyan-500/20"
        >
          <Plus className="w-3.5 h-3.5 text-[#18E6BE]" />
          <span>Log (People)</span>
        </button>

        {onOpenReport && (
          <button
            onClick={onOpenReport}
            className="px-3.5 py-2 rounded-xl bg-[#102638] hover:bg-[#16344d] text-cyan-300 font-semibold text-xs flex items-center gap-1.5 transition-all border border-cyan-500/20"
          >
            <FileText className="w-3.5 h-3.5 text-[#18E6BE]" />
            <span>Report</span>
          </button>
        )}
      </PageHeader>

      {/* 1b. AAJ KA DOODH: quick entry for today */}
      {isTodayInSelectedMonth && consumers.length > 0 && (
        <div className="bg-[#0B1D2C] rounded-3xl p-4 border border-cyan-500/30 shadow-[0_8px_24px_rgba(0,0,0,0.22)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-100 text-base">Aaj ka doodh</h3>
              <p className="text-[11px] text-slate-400">{formatDate(todayStr, 'short')} · Kam ya zyada ho to - / + dabayein</p>
            </div>
            <button
              type="button"
              onClick={handleMarkTodayAllSupplied}
              className="px-3 h-9 rounded-xl bg-teal-950/60 text-teal-300 text-xs font-bold flex items-center gap-1.5 border border-teal-500/40 shrink-0 active:scale-95"
            >
              <CheckCheck className="w-3.5 h-3.5" /> Sab pura
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {consumers.map(c => isMilkDayActive(c, todayStr) ? (
              <MilkPersonEntry
                key={c.id}
                consumer={c}
                state={getMilkDayState(c, logMap.get(`${todayStr}_${c.id}`))}
                onSetKg={(kg) => handleSetKg(todayStr, c, kg)}
              />
            ) : (
              <div key={c.id} className="p-3 rounded-2xl border border-slate-800 text-xs text-slate-400">
                {c.name}: shuru {formatDate(getMilkStartDate(c, selectedMonth), 'short')} se
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. MAIN MONTHLY STAT CARDS (4 CARDS MATCHING PANEL 5) */}
      <div className="hidden md:grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Card 1: Total Bill */}
        <MetricCard
          title="Total Milk Bill"
          value={formatCurrency(totalMonthlyAmount)}
          subtitle={`@ ${ratePerKg} PKR / KG`}
          icon={Milk}
          variant="default"
        />

        {/* Card 2: Paid Amount */}
        <MetricCard
          title="Paid Amount"
          value={formatCurrency(paidAmount)}
          subtitle={currentMonthRecord?.paymentDate 
            ? `Paid on ${formatDate(currentMonthRecord.paymentDate, 'short')}` 
            : paidAmount > 0 
            ? 'Recorded' 
            : 'No payment yet'}
          icon={CheckCircle2}
          variant="success"
        />

        {/* Card 3: Remaining Balance */}
        <MetricCard
          title="Remaining Balance"
          value={formatCurrency(remainingAmount)}
          subtitle={remainingAmount === 0 ? 'All Cleared (Nil)' : paymentStatus === 'partial' ? 'Partial Balance Due' : 'Pending Full Payment'}
          icon={Wallet}
          variant={remainingAmount === 0 ? 'success' : 'danger'}
        />

        {/* Card 4: Supplied Milk */}
        <MetricCard
          title="Supplied Milk"
          value={`${totalSuppliedKg} KG`}
          subtitle={`Missed: ${totalMissedDays}d (${totalMissedKg}kg)`}
          icon={Calendar}
          variant="accent"
        />
      </div>

      {/* 3. MONTHLY SETTLEMENT & PAYMENT ACTION BANNER */}
      <div className="bg-[#0B1D2C] rounded-2xl p-4 sm:p-5 border border-slate-700/50 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className={`p-2.5 rounded-xl border ${
              paymentStatus === 'paid' ? 'bg-teal-500/20 text-teal-300 border-teal-500/40' :
              paymentStatus === 'partial' ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' :
              'bg-rose-500/20 text-rose-300 border-rose-500/40'
            }`}>
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-slate-100 text-sm sm:text-base">
                  Milk bill · {getMonthYearFormatted(selectedMonth)}
                </h3>
                <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border ${
                  paymentStatus === 'paid' ? 'bg-teal-500/20 text-teal-300 border-teal-500/40' :
                  paymentStatus === 'partial' ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' :
                  'bg-rose-500/20 text-rose-300 border-rose-500/40'
                }`}>
                  {paymentStatus === 'paid' ? 'Paid / Cleared' : paymentStatus === 'partial' ? 'Partially Paid' : 'Unpaid'}
                </span>
              </div>
              <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
                {currentMonthRecord?.paymentDate 
                  ? `Last recorded on ${formatDate(currentMonthRecord.paymentDate, 'short')} via ${currentMonthRecord.paymentMethod || 'Cash'}`
                  : 'Record payments made to the milkman and track carryover remaining'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={handleOpenPaymentModal}
              className="px-3.5 py-2 rounded-xl bg-[#18E6BE] hover:bg-[#23F2CB] text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-md shadow-[#18E6BE]/20 transition-all active:scale-95"
            >
              <CreditCard className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>{currentMonthRecord ? 'Update Payment' : 'Record Payment'}</span>
            </button>

            {paymentStatus !== 'paid' && totalPayable > 0 && (
              <button
                onClick={handleMarkAsFullyPaid}
                className="px-3 py-2 rounded-xl bg-[#102638] hover:bg-[#16344d] text-teal-300 border border-teal-500/30 font-bold text-xs flex items-center gap-1.5 transition-all active:scale-95"
                title="Mark the entire bill as paid"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[#18E6BE]" />
                <span>Mark Fully Paid</span>
              </button>
            )}

            <button
              onClick={handleSendWhatsAppReceipt}
              className="p-2 rounded-xl bg-[#102638] hover:bg-[#16344d] text-teal-300 border border-teal-500/30 font-bold text-xs flex items-center gap-1.5 transition-all active:scale-95"
              title="Share payment summary on WhatsApp"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#18E6BE]" />
              <span className="hidden sm:inline">WhatsApp</span>
            </button>
          </div>
        </div>

        {/* Financial Flow Breakdown Row */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1 text-center">
          <div className="bg-[#071724] p-2.5 rounded-xl border border-slate-800">
            <div className="text-[10px] font-semibold text-slate-400 uppercase">Month Milk Bill</div>
            <div className="text-sm sm:text-base font-bold text-slate-100 mt-0.5">
              {formatCurrency(totalMonthlyAmount)}
            </div>
            <div className="text-[10px] text-slate-500">{totalSuppliedKg} KG × {ratePerKg}</div>
          </div>

          <div className="bg-[#071724] p-2.5 rounded-xl border border-slate-800">
            <div className="text-[10px] font-semibold text-slate-400 uppercase">Previous Remaining</div>
            <div className="text-sm sm:text-base font-bold text-slate-300 mt-0.5">
              {formatCurrency(previousRemaining)}
            </div>
            <div className="text-[10px] text-slate-500">Past arrears</div>
          </div>

          <div className="bg-[#071724] p-2.5 rounded-xl border border-slate-800">
            <div className="text-[10px] font-semibold text-slate-400 uppercase">Total Payable</div>
            <div className="text-sm sm:text-base font-bold text-cyan-300 mt-0.5">
              {formatCurrency(totalPayable)}
            </div>
            <div className="text-[10px] text-slate-500">Bill + Arrears</div>
          </div>

          <div className="bg-[#071724] p-2.5 rounded-xl border border-teal-500/30">
            <div className="text-[10px] font-semibold text-teal-400 uppercase">Paid Amount</div>
            <div className="text-sm sm:text-base font-bold text-teal-300 mt-0.5">
              {formatCurrency(paidAmount)}
            </div>
            <div className="text-[10px] text-teal-500 font-medium truncate">
              {currentMonthRecord?.paymentMethod || (paidAmount > 0 ? 'Recorded' : 'Unpaid')}
            </div>
          </div>

          <div className={`p-2.5 rounded-xl border col-span-2 sm:col-span-1 ${
            remainingAmount === 0 
              ? 'bg-teal-950/30 text-teal-300 border-teal-500/40' 
              : 'bg-rose-950/30 text-rose-300 border-rose-500/40'
          }`}>
            <div className="text-[10px] font-bold uppercase tracking-wider">Remaining Balance</div>
            <div className="text-sm sm:text-base font-bold mt-0.5">
              {formatCurrency(remainingAmount)}
            </div>
            <div className="text-[10px] font-medium truncate">
              {remainingAmount === 0 ? 'Nil (Cleared)' : 'Baqaya to pay'}
            </div>
          </div>
        </div>

        {currentMonthRecord?.notes && (
          <div className="text-xs bg-[#071724] p-2.5 rounded-xl text-slate-300 border border-slate-800 flex items-center gap-1.5">
            <span className="font-semibold text-slate-400">Note:</span>
            <span>"{currentMonthRecord.notes}"</span>
          </div>
        )}
      </div>

      {/* 6. DAILY ATTENDANCE & DELIVERY TABLE */}
      <div className="bg-[#0B1D2C] rounded-2xl border border-slate-700/50 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-cyan-400 shrink-0" />
              <h3 className="font-bold text-slate-100 text-sm sm:text-base truncate">
                Roz ka hisaab · {getMonthYearFormatted(selectedMonth)}
              </h3>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">Kisi bhi din par tap karke kg likhein</p>
          </div>
          <button
            onClick={handleMarkEntireMonthSupplied}
            className="px-3 h-9 rounded-xl bg-[#102638] hover:bg-[#16344d] text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-700 shrink-0"
          >
            <CheckCheck className="w-3.5 h-3.5 text-cyan-400" />
            <span>Fill Month</span>
          </button>
        </div>

        {/* Phone: one compact row per day */}
        <div className="md:hidden divide-y divide-slate-800/80">
          {monthDays.map(day => (
            <MilkDayRow
              key={day.dateStr}
              dayLabel={String(day.day)}
              weekday={day.dayOfWeek.slice(0, 3)}
              isToday={day.dateStr === todayStr}
              ratePerKg={ratePerKg}
              onOpen={() => handleOpenDayModal(day)}
              people={consumers.map(c => ({
                consumer: c,
                state: isMilkDayActive(c, day.dateStr) ? getMilkDayState(c, logMap.get(`${day.dateStr}_${c.id}`)) : null
              }))}
            />
          ))}
          <div className="flex items-center justify-between px-3 py-3 bg-[#071724] font-bold">
            <span className="text-sm text-slate-300">Mahine ka total</span>
            <span className="text-right">
              <span className="block text-sm text-slate-100">{totalSuppliedKg} kg</span>
              <span className="block text-xs text-teal-400">{formatCurrency(totalMonthlyAmount)}</span>
            </span>
          </div>
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-[#102638] text-slate-400 border-b border-slate-700/60 text-[11px] sm:text-xs uppercase font-semibold tracking-wider">
                <th className="py-3 px-3 sm:px-4 w-28">Date</th>
                {consumers.map(c => (
                  <th key={c.id} className="py-3 px-3 sm:px-4 text-center">
                    {c.name} ({c.defaultDailyKg}kg)
                  </th>
                ))}
                <th className="py-3 px-3 sm:px-4 text-right">Daily KG</th>
                <th className="py-3 px-3 sm:px-4 text-right">Daily Cost</th>
                <th className="py-3 px-2 sm:px-3 text-center w-12">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 font-medium text-slate-200">
              {monthDays.map(day => {
                let dayTotalKg = 0;
                const isToday = day.dateStr === todayStr;

                return (
                  <tr 
                    key={day.dateStr} 
                    onClick={() => handleOpenDayModal(day)}
                    className={`transition-colors cursor-pointer group ${
                      isToday 
                        ? 'bg-[#102638]/70 hover:bg-[#102638]' 
                        : 'hover:bg-[#102638]/40'
                    }`}
                  >
                    <td className="py-3 px-3 sm:px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-100">{day.day} {getMonthYearFormatted(selectedMonth).split(' ')[0]}</span>
                        {isToday && (
                          <span className="px-1.5 py-0.5 rounded bg-[#18E6BE] text-slate-950 text-[9px] font-black uppercase">
                            Today
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 font-semibold uppercase">{day.dayOfWeek}</div>
                    </td>

                    {consumers.map(c => {
                      if (!isMilkDayActive(c, day.dateStr)) return (
                        <td key={c.id} className="py-3 px-2 text-center text-xs text-slate-500">Not started</td>
                      );
                      const key = `${day.dateStr}_${c.id}`;
                      const log = logMap.get(key);
                      const status = log ? log.status : 'supplied';
                      const actualKg = log ? Number(log.actualKg) : Number(c.defaultDailyKg);

                      const isCustom = status === 'custom';
                      const isMissed = status === 'missed' || (!isCustom && actualKg === 0);

                      if (!isMissed) {
                        dayTotalKg += actualKg;
                      }

                      return (
                        <td key={c.id} className="py-3 px-2 sm:px-4 text-center">
                          <div className="inline-flex items-center justify-center">
                            {isMissed ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-rose-500/20 text-rose-300 font-bold text-xs border border-rose-500/40">
                                <XIcon className="w-3.5 h-3.5 stroke-[2.5]" />
                                <span>Missed</span>
                              </span>
                            ) : isCustom ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-cyan-500/20 text-cyan-300 font-bold text-xs border border-cyan-500/40">
                                <span>{actualKg} KG</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-teal-500/20 text-teal-300 font-bold text-xs border border-teal-500/40">
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                <span>{actualKg} KG</span>
                              </span>
                            )}
                          </div>
                        </td>
                      );
                    })}

                    <td className="py-3 px-3 sm:px-4 text-right font-bold text-slate-100">
                      {dayTotalKg} KG
                    </td>

                    <td className="py-3 px-3 sm:px-4 text-right font-bold text-teal-400">
                      {formatCurrency(dayTotalKg * ratePerKg)}
                    </td>

                    <td className="py-3 px-2 sm:px-3 text-center">
                      <div className="w-7 h-7 rounded-lg bg-[#071724] group-hover:bg-[#102638] group-hover:text-cyan-300 flex items-center justify-center text-slate-500 transition-colors mx-auto border border-slate-800">
                        <ChevronRight className="w-4 h-4" />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-[#071724] font-bold text-slate-100 border-t border-slate-700">
              <tr>
                <td className="py-3.5 px-3 sm:px-4">Monthly Total</td>
                {consumers.map(c => {
                  const stat = consumerStats[c.id];
                  return (
                    <td key={c.id} className="py-3.5 px-3 sm:px-4 text-center">
                      <div className="text-sm font-bold text-slate-100">{stat?.suppliedKg || 0} KG</div>
                      <div className="text-[11px] text-slate-400 font-medium">
                        {formatCurrency(stat?.cost || 0)}
                      </div>
                    </td>
                  );
                })}
                <td className="py-3.5 px-3 sm:px-4 text-right text-base text-slate-100 font-bold">
                  {totalSuppliedKg} KG
                </td>
                <td className="py-3.5 px-3 sm:px-4 text-right text-base text-teal-400 font-bold">
                  {formatCurrency(totalMonthlyAmount)}
                </td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* 4. PERSON-WISE BREAKDOWN CARDS */}
      <div className="bg-[#0B1D2C] rounded-2xl p-4 sm:p-5 border border-slate-700/50 shadow-sm">
        <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-3">
          Har banda ka bill ({getMonthYearFormatted(selectedMonth)})
        </h3>
        <p className="text-xs text-slate-400 mb-3">Start date se pehle ke din bill mein nahi gine jate. Jo din mark nahi kiya, wo pura (roz ka quota) gina jata hai.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {consumers.map(c => {
            const stat = consumerStats[c.id];
            return (
              <div key={c.id} className="p-3.5 bg-[#071724] rounded-xl border border-slate-800 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-100 text-sm">{c.name}</span>
                    <span className="text-xs bg-[#102638] text-cyan-300 border border-cyan-500/30 font-bold px-2 py-0.5 rounded-md">
                      {c.defaultDailyKg} kg/day
                    </span>
                  </div>
                  <button type="button" onClick={() => handleEditConsumer(c)}
                    className="mt-2 text-xs text-cyan-300 underline underline-offset-2">
                    Start: {formatDate(getMilkStartDate(c, selectedMonth), 'short')} · Edit
                  </button>
                  <div className="text-[11px] text-slate-400 mt-1">{stat.eligibleDays} eligible days · Start date included</div>
                  <div className="mt-2 text-lg font-bold text-slate-100">
                    {formatCurrency(stat.cost)}
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-800">
                  <span>Supplied: <strong className="text-slate-200">{stat.suppliedKg} KG</strong></span>
                  <span className="text-rose-400 font-medium">Missed: {stat.missedDays}d ({stat.missedKg}kg)</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 7. DAY SHEET: bottom sheet on phone, dialog on desktop */}
      {selectedDayForEdit && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/75 backdrop-blur-sm"
          onClick={(e) => { if (e.target === e.currentTarget) setSelectedDayForEdit(null); }}
        >
          <div className="bg-[#0B1D2C] w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 shadow-2xl border border-cyan-500/30 max-h-[88vh] flex flex-col pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="sm:hidden mx-auto w-10 h-1 rounded-full bg-slate-700 mb-3" />
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-100 text-base leading-tight">
                  {selectedDayForEdit.dateStr === todayStr ? 'Aaj · ' : ''}{selectedDayForEdit.day} {getMonthYearFormatted(selectedMonth)}
                </h3>
                <p className="text-xs text-slate-400">{selectedDayForEdit.dayOfWeek} · Har banda ka doodh likhein</p>
              </div>
              <button
                onClick={() => setSelectedDayForEdit(null)}
                aria-label="Close"
                className="p-2 text-slate-400 hover:text-slate-200 rounded-xl hover:bg-[#102638] shrink-0"
              >
                <XIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-3 space-y-2">
              {consumers.map(consumer => isMilkDayActive(consumer, selectedDayForEdit.dateStr) ? (
                <MilkPersonEntry
                  key={consumer.id}
                  consumer={consumer}
                  state={getMilkDayState(consumer, logMap.get(`${selectedDayForEdit.dateStr}_${consumer.id}`))}
                  onSetKg={(kg) => handleSetKg(selectedDayForEdit.dateStr, consumer, kg)}
                />
              ) : (
                <div key={consumer.id} className="p-3 rounded-2xl border border-slate-800 text-xs text-slate-400">
                  {consumer.name}: shuru {formatDate(getMilkStartDate(consumer, selectedMonth), 'short')} se
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-800 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleMarkDayAllSupplied(selectedDayForEdit.dateStr)}
                className="h-11 text-sm font-bold text-teal-300 bg-teal-950/60 hover:bg-teal-900/70 rounded-xl border border-teal-500/30 flex items-center justify-center gap-1.5"
              >
                <CheckCheck className="w-4 h-4" /> Sab pura
              </button>
              <button
                type="button"
                onClick={() => setSelectedDayForEdit(null)}
                className="h-11 bg-[#18E6BE] hover:bg-[#23F2CB] text-slate-950 rounded-xl text-sm font-bold shadow-md shadow-[#18E6BE]/20"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 8. MODAL: MANAGE CONSUMERS */}
      {isConsumersModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#0B1D2C] rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-cyan-500/30 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-bold text-slate-100 text-lg">
                Manage Milk Consumers
              </h3>
              <button
                onClick={() => {
                  setIsConsumersModalOpen(false);
                  setEditingConsumer(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-[#102638]"
              >
                <XIcon className="w-5 h-5" />
              </button>
            </div>

            {/* Add / Edit Form */}
            <form onSubmit={handleSaveConsumer} className="bg-[#071724] p-3.5 rounded-xl my-3 border border-slate-800 space-y-3">
              <div className="text-xs font-bold text-slate-300">
                {editingConsumer ? `Edit ${editingConsumer.name}` : 'Add New Person'}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <input
                    type="text"
                    required
                    placeholder="Name (e.g. Saleem)"
                    value={newConsumerName}
                    onChange={(e) => setNewConsumerName(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0B1D2C] border border-slate-700 rounded-xl text-xs font-medium text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    required
                    placeholder="KG/day (e.g. 3)"
                    value={newConsumerQuota}
                    onChange={(e) => setNewConsumerQuota(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0B1D2C] border border-slate-700 rounded-xl text-xs font-medium text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="milk-month-start" className="block text-xs font-medium text-slate-300 mb-1">
                  Start date for {getMonthYearFormatted(selectedMonth)}
                </label>
                <input id="milk-month-start" type="date" required min={`${selectedMonth}-01`}
                  max={monthDays[monthDays.length - 1]?.dateStr}
                  value={newConsumerStartDate || `${selectedMonth}-01`}
                  onChange={e => setNewConsumerStartDate(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0B1D2C] border border-slate-700 rounded-xl text-sm text-slate-100" />
                <p className="text-[11px] text-slate-400 mt-1">Billing includes this date through month-end. Other months keep their own dates.</p>
              </div>
              {consumerSaveError && <p role="alert" className="text-xs text-rose-300">{consumerSaveError}</p>}
              <div className="flex justify-end gap-2">
                {editingConsumer && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingConsumer(null);
                      setNewConsumerName('');
                      setNewConsumerQuota('1');
                      setNewConsumerStartDate('');
                      setConsumerSaveError('');
                    }}
                    className="px-3 py-1.5 text-xs text-slate-300 hover:text-white bg-[#102638] rounded-xl border border-slate-700"
                  >
                    Cancel Edit
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSavingConsumer}
                  className="px-4 py-1.5 bg-[#18E6BE] hover:bg-[#23F2CB] text-slate-950 rounded-xl font-bold text-xs shadow-md shadow-[#18E6BE]/20"
                >
                  {isSavingConsumer ? 'Saving…' : editingConsumer ? 'Save Person & Start Date' : '+ Add Person'}
                </button>
              </div>
            </form>

            {/* Active List */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-2">
              <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Current People ({consumers.length})
              </div>
              {consumers.map(c => (
                <div key={c.id} className="p-3 bg-[#071724] rounded-xl border border-slate-800 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-100 text-sm">{c.name}</div>
                    <div className="text-xs text-teal-400 font-semibold">{c.defaultDailyKg} kg / day quota</div>
                    <div className="text-xs text-slate-400">Starts {formatDate(getMilkStartDate(c, selectedMonth), 'short')}</div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        handleEditConsumer(c);
                      }}
                      className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-[#102638] rounded-lg"
                      title="Edit"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteConsumer(c.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-800 flex justify-end">
              <button
                onClick={() => setIsConsumersModalOpen(false)}
                className="px-4 py-1.5 bg-[#102638] hover:bg-[#16344d] text-slate-200 rounded-xl text-xs font-bold border border-slate-700"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 9. MODAL: SET RATE */}
      {isRateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#0B1D2C] rounded-2xl max-w-xs w-full p-5 shadow-2xl border border-cyan-500/30">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <h3 className="font-bold text-slate-100 text-sm">
                Set Milk Rate (PKR / KG)
              </h3>
              <button
                onClick={() => setIsRateModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-[#102638]"
              >
                <XIcon className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRate} className="space-y-3 mt-3">
              <div>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  value={newRateInput}
                  onChange={(e) => setNewRateInput(e.target.value)}
                  className="w-full px-3 py-2 bg-[#071724] border border-slate-700 rounded-xl text-lg font-bold text-slate-100 text-center focus:outline-none focus:border-cyan-400"
                />
                <span className="text-[11px] text-slate-400 text-center block mt-1">
                  Default is 260 PKR / KG
                </span>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsRateModalOpen(false)}
                  className="px-3 py-1.5 text-xs text-slate-300 hover:text-white bg-[#102638] rounded-xl border border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#18E6BE] hover:bg-[#23F2CB] text-slate-950 rounded-xl font-bold text-xs shadow-md shadow-[#18E6BE]/20"
                >
                  Save Rate
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 10. MODAL: RECORD / UPDATE MILK PAYMENT & REMAINING */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#0B1D2C] rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-cyan-500/30 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-[#102638] text-cyan-400 border border-cyan-500/30">
                  <CreditCard className="w-5 h-5 text-[#18E6BE]" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-100 text-sm sm:text-base">
                    Record Milk Payment
                  </h3>
                  <p className="text-xs text-slate-400">
                    {getMonthYearFormatted(selectedMonth)} Account
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsPaymentModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-200 rounded-lg hover:bg-[#102638]"
              >
                <XIcon className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePayment} className="space-y-4 mt-4">
              {/* Overview Summary Box */}
              <div className="bg-[#071724] p-3.5 rounded-xl border border-slate-800 grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="text-[10px] font-semibold uppercase text-slate-400">Milk Bill</div>
                  <div className="text-xs sm:text-sm font-bold text-slate-100 mt-0.5">
                    {formatCurrency(totalMonthlyAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase text-slate-400">Past Arrears</div>
                  <div className="text-xs sm:text-sm font-bold text-slate-300 mt-0.5">
                    {formatCurrency(parseFloat(paymentForm.previousRemaining) || 0)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase text-teal-400">Total Due</div>
                  <div className="text-xs sm:text-sm font-bold text-teal-300 mt-0.5">
                    {formatCurrency(totalMonthlyAmount + (parseFloat(paymentForm.previousRemaining) || 0))}
                  </div>
                </div>
              </div>

              {/* Previous Remaining / Arrears Input */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Previous Remaining (Past Arrears)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-bold">PKR</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={paymentForm.previousRemaining}
                    onChange={(e) => handlePrevRemainingChange(e.target.value)}
                    className="w-full pl-12 pr-3 py-2 bg-[#071724] border border-slate-700 rounded-xl text-sm font-bold text-slate-100 placeholder-slate-600 focus:outline-none focus:border-cyan-400"
                    placeholder="0"
                  />
                </div>
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  Defaults to remaining balance of previous month ({prevMonthStr})
                </span>
              </div>

              {/* Paid Amount Input */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-300">
                    Paid Amount (This Month) *
                  </label>
                  <button
                    type="button"
                    onClick={() => handlePaidAmountChange(String(totalMonthlyAmount + (parseFloat(paymentForm.previousRemaining) || 0)))}
                    className="text-[11px] font-bold text-cyan-400 hover:text-cyan-300 underline"
                  >
                    Set Full ({formatCurrency(totalMonthlyAmount + (parseFloat(paymentForm.previousRemaining) || 0))})
                  </button>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-bold">PKR</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={paymentForm.paidAmount}
                    onChange={(e) => handlePaidAmountChange(e.target.value)}
                    className="w-full pl-12 pr-3 py-2 bg-[#071724] border border-cyan-500/40 rounded-xl text-base font-bold text-[#18E6BE] placeholder-slate-600 focus:outline-none focus:border-cyan-400"
                    placeholder="e.g. 15000"
                    autoFocus
                  />
                </div>
              </div>

              {/* Remaining Balance (Calculated / Override) */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Remaining Balance (Baqaya)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs text-slate-500 font-bold">PKR</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={paymentForm.remainingAmount}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, remainingAmount: e.target.value }))}
                    className="w-full pl-12 pr-3 py-2 bg-[#071724] border border-slate-700 rounded-xl text-sm font-bold text-slate-100 placeholder-slate-600 focus:outline-none focus:border-cyan-400"
                    placeholder="0"
                  />
                </div>
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  Automatically calculated as (Total Due - Paid). You can manually adjust if needed.
                </span>
              </div>

              {/* Payment Date & Method */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Payment Date
                  </label>
                  <input
                    type="date"
                    required
                    value={paymentForm.paymentDate}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, paymentDate: e.target.value }))}
                    className="w-full px-3 py-2 bg-[#071724] border border-slate-700 rounded-xl text-xs font-medium text-slate-200 focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={paymentForm.paymentMethod}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, paymentMethod: e.target.value as any }))}
                    className="w-full px-3 py-2 bg-[#071724] border border-slate-700 rounded-xl text-xs font-medium text-slate-200 focus:outline-none focus:border-cyan-400"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Easypaisa">Easypaisa</option>
                    <option value="JazzCash">JazzCash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={paymentForm.notes}
                  onChange={(e) => setPaymentForm(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="e.g. Paid to milkman Aslam in cash"
                  className="w-full px-3 py-2 bg-[#071724] border border-slate-700 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsPaymentModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white bg-[#102638] rounded-xl border border-slate-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#18E6BE] hover:bg-[#23F2CB] active:scale-95 text-slate-950 rounded-xl font-bold text-xs shadow-md shadow-[#18E6BE]/20 transition-all"
                >
                  Save Payment Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
