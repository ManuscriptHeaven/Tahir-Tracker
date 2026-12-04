import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { PetrolRefill } from '../../types';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  getMonthYearFormatted
} from '../../utils/formatters';
import { getTodayLocalDateStr, addMonthsLocalDate } from '../../utils/dateTime';
import { multiplyMoney, normalizeMoney } from '../../utils/money';
import {
  calculatePetrolIntervals,
  calculateMonthlyPetrolStats,
  validateRefillInput,
  litresFromAmount,
  getLatestPricePerLitre,
  percentChange,
  ProcessedRefill
} from '../../utils/petrolCalculations';
import {
  Fuel,
  FileText,
  Gauge,
  Trash2,
  Pencil,
  X,
  AlertCircle,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Navigation,
  ChevronDown
} from 'lucide-react';
import { PageHeader } from '../ui/PageHeader';
import { EmptyState } from '../ui/EmptyState';

interface PetrolTrackerProps {
  selectedMonth: string; // YYYY-MM
  onOpenReport?: () => void;
  /** Set by the bottom + button to open the add form straight away. */
  entryRequest?: { nonce: number } | null;
  onEntryHandled?: () => void;
}

const FULL_TANK_PREF_KEY = 'tahir_tracker_petrol_last_full_tank';
const readFullTankPref = () => {
  try { return localStorage.getItem(FULL_TANK_PREF_KEY) === '1'; } catch { return false; }
};
const saveFullTankPref = (value: boolean) => {
  try { localStorage.setItem(FULL_TANK_PREF_KEY, value ? '1' : '0'); } catch { /* storage blocked */ }
};

/** Used only before the first refill is ever saved. */
const FALLBACK_PRICE_PER_LITRE = 270;

const inputClass = 'w-full px-3 py-2.5 bg-[#071724] border border-slate-700 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400';

const ChangeBadge: React.FC<{ change: number | null; lowerIsGood?: boolean }> = ({ change, lowerIsGood = true }) => {
  if (change === null || change === 0) return null;
  const up = change > 0;
  const good = lowerIsGood ? !up : up;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[10px] font-bold ${good ? 'text-teal-300' : 'text-rose-300'}`}>
      <Icon className="w-3 h-3" />{up ? '+' : ''}{change}%
    </span>
  );
};

const StatTile: React.FC<{ label: string; value: string; sub?: React.ReactNode; accent?: string }> = ({ label, value, sub, accent = 'text-slate-50' }) => (
  <div className="bg-[#0B1D2C] rounded-2xl p-3.5 border border-slate-700/50">
    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</div>
    <div className={`text-lg sm:text-xl font-extrabold mt-0.5 ${accent}`}>{value}</div>
    {sub && <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5 flex-wrap">{sub}</div>}
  </div>
);

const TypeBadge: React.FC<{ refill: ProcessedRefill }> = ({ refill }) => {
  if (refill.calculationType === 'partial') {
    return <span className="px-2 py-0.5 rounded-md bg-[#102638] text-slate-300 border border-slate-700 text-[10px] font-semibold">Partial</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-500/15 text-teal-300 border border-teal-500/40 text-[10px] font-bold">
      <CheckCircle2 className="w-3 h-3" /> Full tank
    </span>
  );
};

export const PetrolTracker: React.FC<PetrolTrackerProps> = ({
  selectedMonth,
  onOpenReport,
  entryRequest,
  onEntryHandled
}) => {
  const liveRefills = useLiveQuery(() => db.petrol_refills.orderBy('odometerReading').toArray());
  const allRefills = liveRefills || [];

  const allProcessedRefills = useMemo(() => calculatePetrolIntervals(allRefills), [allRefills]);
  const monthlyRefills = useMemo(
    () => allProcessedRefills.filter(r => r.date.startsWith(selectedMonth)).reverse(),
    [allProcessedRefills, selectedMonth]
  );
  const monthlyStats = useMemo(() => calculateMonthlyPetrolStats(allRefills, selectedMonth), [allRefills, selectedMonth]);
  const previousMonth = addMonthsLocalDate(selectedMonth, -1);
  const prevStats = useMemo(() => calculateMonthlyPetrolStats(allRefills, previousMonth), [allRefills, previousMonth]);

  const lastPrice = getLatestPricePerLitre(allRefills, FALLBACK_PRICE_PER_LITRE);
  const latestRefill = allProcessedRefills.length > 0 ? allProcessedRefills[allProcessedRefills.length - 1] : null;
  const previousOdoSuggestion = latestRefill ? latestRefill.odometerReading : 0;

  // Form state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingRefill, setEditingRefill] = useState<PetrolRefill | null>(null);
  const [entryMode, setEntryMode] = useState<'amount' | 'litres'>('amount');
  const [date, setDate] = useState(getTodayLocalDateStr());
  const [odometerReading, setOdometerReading] = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [litres, setLitres] = useState('');
  const [pricePerLitre, setPricePerLitre] = useState('');
  const [isFullTank, setIsFullTank] = useState(false);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);

  const priceNum = parseFloat(pricePerLitre);
  const computedLitres = entryMode === 'amount' ? litresFromAmount(parseFloat(amountPaid), priceNum) : parseFloat(litres);
  const computedCost = entryMode === 'amount'
    ? normalizeMoney(parseFloat(amountPaid) || 0)
    : (computedLitres > 0 && priceNum > 0 ? multiplyMoney(computedLitres, priceNum) : 0);
  const odoNum = parseFloat(odometerReading);
  const kmSinceLast = !editingRefill && previousOdoSuggestion > 0 && odoNum > previousOdoSuggestion
    ? odoNum - previousOdoSuggestion
    : null;

  /** Saves derived distance / mileage, writing only records that changed so sync stays light. */
  const recalculateAllRefills = async () => {
    const records = await db.petrol_refills.toArray();
    const byId = new Map(records.map(r => [r.id, r]));
    const processed = calculatePetrolIntervals(records);
    const nowIso = new Date().toISOString();
    const updates: { key: string; changes: Partial<PetrolRefill> }[] = [];
    for (const p of processed) {
      const next = {
        isFullTank: p.isFullTank ?? false,
        distanceTravelled: p.distanceUntilNextRefill ?? (p.calculationType === 'completed' ? p.intervalDistance : p.stepDistance),
        mileageKmpl: p.mileageKmpl || 0,
        costPerKm: p.refillCostPerKm ?? p.costPerKm ?? 0
      };
      const current = byId.get(p.id);
      if (
        !current ||
        Boolean(current.isFullTank) !== next.isFullTank ||
        current.distanceTravelled !== next.distanceTravelled ||
        current.mileageKmpl !== next.mileageKmpl ||
        current.costPerKm !== next.costPerKm
      ) {
        updates.push({ key: p.id, changes: { ...next, updatedAt: nowIso } });
      }
    }
    if (updates.length > 0) await db.petrol_refills.bulkUpdate(updates);
  };

  const handleSaveRefill = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const currentOdo = parseFloat(odometerReading);
    const qtyLitres = computedLitres;
    const priceLtr = priceNum;

    const sortedOtherRefills = allRefills
      .filter(r => !editingRefill || r.id !== editingRefill.id)
      .sort((a, b) => a.odometerReading - b.odometerReading);

    let precedingOdo = 0;
    for (let i = sortedOtherRefills.length - 1; i >= 0; i--) {
      if (sortedOtherRefills[i].date <= date || sortedOtherRefills[i].odometerReading <= currentOdo) {
        precedingOdo = sortedOtherRefills[i].odometerReading;
        break;
      }
    }

    if (entryMode === 'amount' && !(parseFloat(amountPaid) > 0)) {
      setFormError('Enter how many rupees of petrol you bought.');
      return;
    }
    if (!(priceLtr > 0)) {
      setFormError('Enter the price per litre.');
      return;
    }

    const validation = validateRefillInput(currentOdo, qtyLitres, priceLtr, precedingOdo);
    if (!validation.isValid) {
      setFormError(validation.error || 'Please check the refill details.');
      return;
    }

    const succeedingRecord = sortedOtherRefills.find(r => r.date > date && r.odometerReading < currentOdo);
    if (succeedingRecord) {
      setFormError(
        `Meter reading ${currentOdo} km is higher than the later refill on ${formatDate(succeedingRecord.date, 'medium')} (${succeedingRecord.odometerReading} km). Please check it.`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    if (editingRefill) {
      await db.petrol_refills.update(editingRefill.id, {
        date,
        odometerReading: currentOdo,
        litres: qtyLitres,
        pricePerLitre: priceLtr,
        totalCost: computedCost,
        isFullTank,
        notes: notes.trim() || undefined,
        updatedAt: nowIso
      });
    } else {
      const newRefill: PetrolRefill = {
        id: `refill_${Date.now()}`,
        date,
        odometerReading: currentOdo,
        litres: qtyLitres,
        pricePerLitre: priceLtr,
        totalCost: computedCost,
        isFullTank,
        distanceTravelled: 0,
        mileageKmpl: 0,
        costPerKm: 0,
        notes: notes.trim() || undefined,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      await db.petrol_refills.add(newRefill);
    }

    await recalculateAllRefills();
    if (!editingRefill) saveFullTankPref(isFullTank);
    setIsAddModalOpen(false);
    setEditingRefill(null);
  };

  const openNewRefill = () => {
    setEditingRefill(null);
    setEntryMode('amount');
    setDate(getTodayLocalDateStr());
    setOdometerReading('');
    setAmountPaid('');
    setLitres('');
    setPricePerLitre(String(lastPrice));
    setIsFullTank(readFullTankPref());
    setNotes('');
    setFormError(null);
    setShowMore(false);
    setIsAddModalOpen(true);
  };

  // Open the form when asked from the bottom + button (once refills have loaded,
  // so the last price and meter reading are known).
  useEffect(() => {
    if (!entryRequest || liveRefills === undefined) return;
    openNewRefill();
    onEntryHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryRequest?.nonce, liveRefills === undefined]);

  const handleOpenEdit = (refill: PetrolRefill) => {
    setEditingRefill(refill);
    setEntryMode('litres');
    setDate(refill.date);
    setOdometerReading(refill.odometerReading.toString());
    setAmountPaid(String(refill.totalCost));
    setLitres(refill.litres.toString());
    setPricePerLitre(refill.pricePerLitre.toString());
    setIsFullTank(Boolean(refill.isFullTank));
    setNotes(refill.notes || '');
    setFormError(null);
    setShowMore(Boolean(refill.notes));
    setIsAddModalOpen(true);
  };

  const handleDeleteRefill = async (refill: PetrolRefill) => {
    if (!confirm(`Delete the ${formatCurrency(refill.totalCost)} refill on ${formatDate(refill.date, 'medium')}?`)) return;
    await db.petrol_refills.delete(refill.id);
    await recalculateAllRefills();
  };

  const switchMode = (mode: 'amount' | 'litres') => {
    if (mode === entryMode) return;
    // Carry the current numbers across so nothing is lost when switching.
    if (mode === 'litres' && computedLitres > 0) setLitres(String(computedLitres));
    if (mode === 'amount' && computedCost > 0) setAmountPaid(String(Math.round(computedCost)));
    setEntryMode(mode);
    setFormError(null);
  };

  const spendChange = percentChange(monthlyStats.monthlyCost, prevStats.monthlyCost);
  const costKmChange = percentChange(monthlyStats.avgRefillCostPerKm, prevStats.avgRefillCostPerKm);
  const mileageChange = percentChange(monthlyStats.avgMileage, prevStats.avgMileage);
  const prevMonthLabel = getMonthYearFormatted(previousMonth).split(' ')[0];

  return (
    <div className="space-y-4 sm:space-y-6 pb-12">
      <PageHeader
        icon={Fuel}
        title="Petrol"
        subtitle="What you spend on fuel, how far it takes you, and your bike/car's mileage."
        primaryAction={{ label: '+ Add refill', onClick: openNewRefill }}
        secondaryAction={onOpenReport ? { label: 'Petrol report', icon: FileText, onClick: onOpenReport } : undefined}
      />

      {/* Monthly summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile
          label="Spent"
          value={formatCurrency(monthlyStats.monthlyCost)}
          sub={<>
            <span>{formatNumber(monthlyStats.monthlyLitres, 1)} L · {monthlyRefills.length} {monthlyRefills.length === 1 ? 'refill' : 'refills'}</span>
            <ChangeBadge change={spendChange} />
          </>}
        />
        <StatTile
          label="Cost per km"
          value={monthlyStats.avgRefillCostPerKm > 0 ? `Rs ${formatNumber(monthlyStats.avgRefillCostPerKm, 2)}` : '—'}
          accent="text-cyan-300"
          sub={monthlyStats.avgRefillCostPerKm > 0
            ? <><span>vs {prevMonthLabel}</span><ChangeBadge change={costKmChange} /></>
            : <span>Shows after your next refill</span>}
        />
        <StatTile
          label="Mileage"
          value={monthlyStats.avgMileage > 0 ? `${formatNumber(monthlyStats.avgMileage, 1)} km/L` : '—'}
          accent="text-teal-300"
          sub={monthlyStats.avgMileage > 0
            ? <><span>full tank to full tank</span><ChangeBadge change={mileageChange} lowerIsGood={false} /></>
            : <span>Needs two full-tank refills</span>}
        />
        <StatTile
          label="Distance"
          value={`${formatNumber(monthlyStats.loggedTravelKm, 0)} km`}
          sub={<span>between refills this month</span>}
        />
      </div>

      {/* Latest refill */}
      {latestRefill && (
        <div className="bg-[#0B1D2C] border border-amber-500/30 rounded-2xl p-3.5 flex items-center gap-3">
          <div className="w-10 h-10 shrink-0 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
            <Fuel className="w-5 h-5 text-amber-300" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">Last refill · {formatDate(latestRefill.date, 'medium')}</div>
            <div className="text-sm text-slate-200">
              <strong className="text-slate-50">{formatCurrency(latestRefill.totalCost)}</strong> · {formatNumber(latestRefill.litres, 2)} L at Rs {formatNumber(latestRefill.pricePerLitre, 2)}
            </div>
            <div className="text-[11px] text-slate-400">Meter {formatNumber(latestRefill.odometerReading, 0)} km · distance shows when you add the next refill</div>
          </div>
        </div>
      )}

      {/* Refill list */}
      <div>
        <div className="flex items-baseline justify-between mb-2.5">
          <h3 className="font-bold text-slate-100 text-sm sm:text-base">Refills in {getMonthYearFormatted(selectedMonth)}</h3>
          <span className="text-xs text-slate-400">{monthlyRefills.length}</span>
        </div>

        {monthlyRefills.length === 0 ? (
          <EmptyState
            icon={Fuel}
            title="No refills this month"
            description={`Nothing logged for ${getMonthYearFormatted(selectedMonth)} yet.`}
            action={{ label: '+ Add refill', onClick: openNewRefill }}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {monthlyRefills.map(refill => (
              <div key={refill.id} className="bg-[#0B1D2C] rounded-2xl border border-slate-700/50 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-100">{formatDate(refill.date, 'medium')}</span>
                      <TypeBadge refill={refill} />
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {formatNumber(refill.litres, 2)} L × Rs {formatNumber(refill.pricePerLitre, 2)} · meter {formatNumber(refill.odometerReading, 0)} km
                    </div>
                    {refill.notes && <div className="text-xs text-slate-300 mt-0.5 break-words">{refill.notes}</div>}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-base font-extrabold text-slate-50">{formatCurrency(refill.totalCost)}</div>
                    <div className="flex items-center justify-end gap-0.5 mt-0.5">
                      <button onClick={() => handleOpenEdit(refill)} className="p-1.5 text-slate-400 hover:text-cyan-300 rounded-lg hover:bg-[#102638]" aria-label="Edit refill">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => handleDeleteRefill(refill)} className="p-1.5 text-slate-500 hover:text-rose-400 rounded-lg hover:bg-[#102638]" aria-label="Delete refill">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-800 text-center">
                  <div>
                    <div className="text-[10px] uppercase text-slate-500 font-semibold">Ran</div>
                    <div className="text-sm font-bold text-slate-100">
                      {refill.isRefillSegmentComplete && refill.distanceUntilNextRefill !== null
                        ? `${formatNumber(refill.distanceUntilNextRefill, 0)} km`
                        : <span className="text-amber-300 text-xs">In progress</span>}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-500 font-semibold">Per km</div>
                    <div className="text-sm font-bold text-cyan-300">
                      {refill.refillCostPerKm !== null ? `Rs ${formatNumber(refill.refillCostPerKm, 2)}` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-500 font-semibold">Mileage</div>
                    <div className="text-sm font-bold text-teal-300">
                      {refill.calculationType === 'completed' && refill.mileageKmpl > 0
                        ? `${formatNumber(refill.mileageKmpl, 1)} km/L`
                        : <span className="text-slate-500 text-xs">{refill.calculationType === 'baseline' ? 'Starting point' : '—'}</span>}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / edit refill */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm" onClick={() => setIsAddModalOpen(false)}>
          <div
            className="bg-[#0B1D2C] w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-cyan-500/30 shadow-2xl max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-center justify-between px-4 sm:px-5 pt-4 pb-3 border-b border-slate-800">
              <h3 className="font-bold text-slate-100 text-lg flex items-center gap-2">
                <Fuel className="w-5 h-5 text-[#18E6BE]" />
                {editingRefill ? 'Edit refill' : 'Add refill'}
              </h3>
              <button onClick={() => setIsAddModalOpen(false)} className="p-2 -mr-1 text-slate-400 hover:text-slate-200 rounded-xl hover:bg-[#102638]" aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRefill} className="space-y-4 px-4 sm:px-5 py-4" style={{ paddingBottom: 'max(calc(env(safe-area-inset-bottom, 0px) + 1rem), 1rem)' }}>
              {formError && (
                <div className="p-3 bg-rose-950/40 border border-rose-500/40 rounded-xl text-rose-300 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <div className="flex-1 font-semibold">{formError}</div>
                </div>
              )}

              {/* How did you buy it */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#071724] rounded-xl border border-slate-800">
                {([['amount', 'By rupees'], ['litres', 'By litres']] as const).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => switchMode(mode)}
                    className={`py-2 rounded-lg text-xs font-bold transition-colors ${entryMode === mode ? 'bg-[#18E6BE] text-slate-950' : 'text-slate-400'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {entryMode === 'amount' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Amount paid (PKR)</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="1"
                    placeholder="e.g. 2000"
                    value={amountPaid}
                    onChange={(e) => { setAmountPaid(e.target.value); setFormError(null); }}
                    className={`${inputClass} text-lg font-bold`}
                    autoFocus={!editingRefill}
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {[500, 1000, 2000, 3000, 5000].map(v => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => { setAmountPaid(String(v)); setFormError(null); }}
                        className="px-2.5 py-1 rounded-lg bg-[#102638] text-slate-300 text-[11px] font-semibold border border-slate-700 hover:border-cyan-500/40"
                      >
                        {formatNumber(v, 0)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Litres</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.1"
                    placeholder="e.g. 10.5"
                    value={litres}
                    onChange={(e) => { setLitres(e.target.value); setFormError(null); }}
                    className={`${inputClass} text-lg font-bold`}
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-300">Meter reading (km)</label>
                  {previousOdoSuggestion > 0 && !editingRefill && (
                    <span className="text-[11px] text-cyan-400 font-semibold">Last: {formatNumber(previousOdoSuggestion, 0)} km</span>
                  )}
                </div>
                <div className="relative">
                  <Gauge className="w-4 h-4 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    inputMode="numeric"
                    step="any"
                    required
                    placeholder={previousOdoSuggestion ? `more than ${previousOdoSuggestion}` : 'e.g. 12400'}
                    value={odometerReading}
                    onChange={(e) => { setOdometerReading(e.target.value); setFormError(null); }}
                    className={`${inputClass} pl-9 font-mono font-bold text-base`}
                  />
                </div>
                {kmSinceLast !== null && (
                  <p className="text-[11px] text-teal-300 mt-1 flex items-center gap-1">
                    <Navigation className="w-3 h-3" /> {formatNumber(kmSinceLast, 0)} km since the last refill
                  </p>
                )}
              </div>

              <label className="flex items-start gap-3 p-3 bg-[#102638] rounded-xl border border-cyan-500/30 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isFullTank}
                  onChange={(e) => setIsFullTank(e.target.checked)}
                  className="mt-0.5 w-5 h-5 rounded border-slate-700 accent-[#18E6BE] cursor-pointer"
                />
                <div className="flex-1">
                  <span className="text-sm font-bold text-slate-100">Tank filled to full</span>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                    Tick only for a full tank. Two full tanks give an exact km/L. Cost per km works for every refill.
                  </p>
                </div>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Price / litre</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={pricePerLitre}
                    onChange={(e) => { setPricePerLitre(e.target.value); setFormError(null); }}
                    className={`${inputClass} font-bold`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Date</label>
                  <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
                </div>
              </div>

              <div className="bg-[#071724] px-3 py-2.5 rounded-xl border border-slate-800 flex items-center justify-between text-sm">
                <span className="text-slate-400">
                  {computedLitres > 0 ? `${formatNumber(computedLitres, 2)} L` : '— L'}
                </span>
                <span className="font-bold text-[#18E6BE]">{formatCurrency(computedCost)}</span>
              </div>

              <button
                type="button"
                onClick={() => setShowMore(v => !v)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#071724] border border-slate-800 text-xs font-semibold text-slate-300"
              >
                <span>Add a note</span>
                <ChevronDown className={`w-4 h-4 transition-transform ${showMore ? 'rotate-180' : ''}`} />
              </button>
              {showMore && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Note</label>
                <input
                  type="text"
                  placeholder="e.g. PSO, highway trip"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={inputClass}
                />
              </div>

              )}

              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setIsAddModalOpen(false)} className="flex-1 py-3 bg-[#102638] text-slate-200 font-semibold rounded-xl text-sm border border-slate-700">
                  Cancel
                </button>
                <button type="submit" className="flex-[2] py-3 bg-[#18E6BE] hover:bg-[#23F2CB] text-slate-950 font-bold rounded-xl text-sm">
                  {editingRefill ? 'Save changes' : 'Save refill'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
