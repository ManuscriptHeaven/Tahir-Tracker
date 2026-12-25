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
import { getTodayLocalDateStr } from '../../utils/dateTime';
import { normalizeMoney } from '../../utils/money';
import {
  calculatePetrolIntervals,
  summarizeRefillRuns,
  litresFromAmount,
  getLatestPricePerLitre
} from '../../utils/petrolCalculations';
import { Fuel, FileText, Gauge, Trash2, X, AlertCircle, ChevronDown, ChevronRight } from 'lucide-react';
import { PageHeader } from '../ui/PageHeader';
import { EmptyState } from '../ui/EmptyState';

interface PetrolTrackerProps {
  selectedMonth: string; // YYYY-MM
  onOpenReport?: () => void;
  /** Set by the bottom + button to open the add form straight away. */
  entryRequest?: { nonce: number } | null;
  onEntryHandled?: () => void;
}

/** Used only before the first refill is ever saved. */
const FALLBACK_PRICE_PER_LITRE = 270;

const inputClass = 'w-full px-3 py-2.5 bg-[#071724] border border-slate-700 rounded-xl text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400';

/** Stable empty value, so memos do not rerun while refills load. */
const EMPTY_REFILLS: PetrolRefill[] = [];

/** Short date, with the year only when it is not this year. */
const refillDate = (dateStr: string) =>
  formatDate(dateStr, dateStr.slice(0, 4) === getTodayLocalDateStr().slice(0, 4) ? 'short' : 'medium');

export const PetrolTracker: React.FC<PetrolTrackerProps> = ({
  selectedMonth,
  onOpenReport,
  entryRequest,
  onEntryHandled
}) => {
  const liveRefills = useLiveQuery(() => db.petrol_refills.orderBy('odometerReading').toArray());
  const allRefills = liveRefills || EMPTY_REFILLS;

  const allProcessedRefills = useMemo(() => calculatePetrolIntervals(allRefills), [allRefills]);
  const monthlyRefills = useMemo(
    () => allProcessedRefills.filter(r => r.date.startsWith(selectedMonth)).reverse(),
    [allProcessedRefills, selectedMonth]
  );
  const runs = useMemo(() => summarizeRefillRuns(allProcessedRefills), [allProcessedRefills]);
  const monthKm = monthlyRefills.reduce((sum, r) => sum + (r.distanceUntilNextRefill ?? 0), 0);
  const longestRun = Math.max(1, ...monthlyRefills.map(r => r.distanceUntilNextRefill ?? 0));

  const lastPrice = getLatestPricePerLitre(allRefills, FALLBACK_PRICE_PER_LITRE);
  const latestRefill = allProcessedRefills.length > 0 ? allProcessedRefills[allProcessedRefills.length - 1] : null;
  const previousOdoSuggestion = latestRefill ? latestRefill.odometerReading : 0;

  // Form state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingRefill, setEditingRefill] = useState<PetrolRefill | null>(null);
  const [date, setDate] = useState(getTodayLocalDateStr());
  const [odometerReading, setOdometerReading] = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [pricePerLitre, setPricePerLitre] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);

  const amountNum = parseFloat(amountPaid);
  const priceNum = parseFloat(pricePerLitre);
  // An older refill may have been typed in litres, so keep its exact figure
  // unless the amount or the rate really changes.
  const amountUnchanged = editingRefill !== null
    && amountNum === editingRefill.totalCost
    && priceNum === editingRefill.pricePerLitre;
  const computedLitres = amountUnchanged ? editingRefill.litres : litresFromAmount(amountNum, priceNum);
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

    const currentOdo = odoNum;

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

    if (!(amountNum > 0)) {
      setFormError('Kitne rupay ka petrol dalwaya, wo likhein.');
      return;
    }
    if (!(currentOdo > 0)) {
      setFormError('Meter ki reading likhein.');
      return;
    }
    if (!(priceNum > 0) || !(computedLitres > 0)) {
      setShowMore(true);
      setFormError('Petrol ka rate (per litre) theek karein.');
      return;
    }
    if (precedingOdo > 0 && currentOdo <= precedingOdo) {
      setFormError(`Meter pichli reading (${formatNumber(precedingOdo, 0)} km) se zyada hona chahiye.`);
      return;
    }

    const succeedingRecord = sortedOtherRefills.find(r => r.date > date && r.odometerReading < currentOdo);
    if (succeedingRecord) {
      setFormError(
        `Ye meter ${formatDate(succeedingRecord.date, 'medium')} wali baad ki entry (${formatNumber(succeedingRecord.odometerReading, 0)} km) se zyada hai. Dobara check karein.`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    if (editingRefill) {
      await db.petrol_refills.update(editingRefill.id, {
        date,
        odometerReading: currentOdo,
        litres: computedLitres,
        pricePerLitre: priceNum,
        totalCost: normalizeMoney(amountNum),
        notes: notes.trim() || undefined,
        updatedAt: nowIso
      });
    } else {
      const newRefill: PetrolRefill = {
        id: `refill_${Date.now()}`,
        date,
        odometerReading: currentOdo,
        litres: computedLitres,
        pricePerLitre: priceNum,
        totalCost: normalizeMoney(amountNum),
        isFullTank: false,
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
    setIsAddModalOpen(false);
    setEditingRefill(null);
  };

  const openNewRefill = () => {
    setEditingRefill(null);
    setDate(getTodayLocalDateStr());
    setOdometerReading('');
    setAmountPaid('');
    setPricePerLitre(String(lastPrice));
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
    setDate(refill.date);
    setOdometerReading(refill.odometerReading.toString());
    setAmountPaid(String(refill.totalCost));
    setPricePerLitre(refill.pricePerLitre.toString());
    setNotes(refill.notes || '');
    setFormError(null);
    setShowMore(false);
    setIsAddModalOpen(true);
  };

  const handleDeleteRefill = async (refill: PetrolRefill) => {
    if (!confirm(`${formatDate(refill.date, 'medium')} ka ${formatCurrency(refill.totalCost)} wala petrol delete karein?`)) return;
    await db.petrol_refills.delete(refill.id);
    await recalculateAllRefills();
    setIsAddModalOpen(false);
    setEditingRefill(null);
  };

  return (
    <div className="space-y-4 sm:space-y-5 pb-12">
      <PageHeader
        icon={Fuel}
        title="Petrol"
        subtitle="Petrol dalwane ke baad kitne km chala"
        primaryAction={{ label: '+ Petrol dalwaya', onClick: openNewRefill }}
        secondaryAction={onOpenReport ? { label: 'Report', icon: FileText, onClick: onOpenReport } : undefined}
      />

      {/* The one number that matters: how far the last petrol went */}
      {runs.current && (
        <div className="bg-[#0B1D2C] rounded-3xl border border-[rgba(24,230,190,0.28)] overflow-hidden">
          <div className="p-5">
            {runs.lastRun ? (
              <>
                <div className="text-sm font-semibold text-[#A9BDCC]">Pichla petrol itna chala</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-5xl sm:text-6xl font-extrabold tracking-tight text-[#18E6BE]">
                    {formatNumber(runs.lastRun.distanceUntilNextRefill!, 0)}
                  </span>
                  <span className="text-xl font-bold text-[#18E6BE]">km</span>
                </div>
                <div className="mt-1.5 text-sm text-[#A9BDCC]">
                  {refillDate(runs.lastRun.date)} ko {formatCurrency(runs.lastRun.totalCost)} ka dalwaya tha
                </div>
              </>
            ) : (
              <>
                <div className="text-lg font-bold text-[#F4F8FB]">Pehli entry ho gayi</div>
                <div className="mt-1 text-sm text-[#A9BDCC]">
                  Agli dafa petrol dalwate waqt meter likhein, phir yahan nazar aayega ke ye petrol kitne km chala.
                </div>
              </>
            )}
          </div>

          {runs.lastRun && (
            <div className="grid grid-cols-2 border-t border-[rgba(70,150,180,0.18)] divide-x divide-[rgba(70,150,180,0.18)]">
              <div className="px-5 py-3">
                <div className="text-xs text-[#A9BDCC]">Average ek dafa mein</div>
                <div className="text-lg font-bold text-[#F4F8FB]">{formatNumber(runs.avgKmPerRefill, 0)} km</div>
              </div>
              <div className="px-5 py-3">
                <div className="text-xs text-[#A9BDCC]">Average 1 litre mein</div>
                <div className="text-lg font-bold text-[#F4F8FB]">
                  {runs.kmPerLitre > 0 ? `~${formatNumber(runs.kmPerLitre, 1)} km` : '—'}
                </div>
              </div>
            </div>
          )}

          <div className="px-5 py-3 border-t border-[rgba(70,150,180,0.18)] bg-[#F7B733]/[0.06] text-sm text-[#A9BDCC]">
            <span className="font-semibold text-[#F7B733]">Abhi chal raha hai:</span>{' '}
            {refillDate(runs.current.date)} wala petrol, meter {formatNumber(runs.current.odometerReading, 0)} se
          </div>
        </div>
      )}

      {/* Refills of the month */}
      <div>
        <div className="flex items-baseline justify-between gap-3 mb-2.5">
          <h3 className="font-bold text-[#F4F8FB] text-base">{getMonthYearFormatted(selectedMonth)}</h3>
          {monthKm > 0 && <span className="text-sm text-[#A9BDCC]">Kul {formatNumber(monthKm, 0)} km</span>}
        </div>

        {monthlyRefills.length === 0 ? (
          <EmptyState
            icon={Fuel}
            title="Is mahine koi entry nahi"
            description="Petrol dalwate waqt sirf raqam aur meter ki reading likhein."
            action={{ label: 'Petrol dalwaya', onClick: openNewRefill }}
          />
        ) : (
          <div className="bg-[#0B1D2C] rounded-2xl border border-[rgba(70,150,180,0.18)] divide-y divide-[rgba(70,150,180,0.14)] overflow-hidden">
            {monthlyRefills.map(refill => {
              const km = refill.distanceUntilNextRefill;
              return (
                <button
                  key={refill.id}
                  type="button"
                  onClick={() => handleOpenEdit(refill)}
                  className="w-full text-left px-4 py-3.5 flex items-center gap-3 hover:bg-[#102638] active:bg-[#102638] transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-semibold text-[#F4F8FB]">{refillDate(refill.date)}</span>
                      {km !== null
                        ? <span className="text-xl font-extrabold text-[#18E6BE] whitespace-nowrap">{formatNumber(km, 0)} km</span>
                        : <span className="text-sm font-semibold text-[#F7B733] whitespace-nowrap">Chal raha hai</span>}
                    </div>
                    <div className="mt-0.5 text-xs text-[#A9BDCC]">
                      {formatCurrency(refill.totalCost)} · meter {formatNumber(refill.odometerReading, 0)}
                    </div>
                    {refill.notes && <div className="mt-0.5 text-xs text-[#A9BDCC] break-words">{refill.notes}</div>}
                    {km !== null && (
                      <div className="mt-2 h-1 rounded-full bg-[#102638]" aria-hidden="true">
                        <div className="h-full rounded-full bg-[#18E6BE]/60" style={{ width: `${(km / longestRun) * 100}%` }} />
                      </div>
                    )}
                  </div>
                  <ChevronRight className="w-4 h-4 shrink-0 text-[#6F899B]" />
                </button>
              );
            })}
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
            aria-labelledby="petrol-form-title"
          >
            <div className="flex items-center justify-between px-4 sm:px-5 pt-4 pb-3 border-b border-slate-800">
              <h3 id="petrol-form-title" className="font-bold text-slate-100 text-lg flex items-center gap-2">
                <Fuel className="w-5 h-5 text-[#18E6BE]" />
                {editingRefill ? 'Entry badlein' : 'Petrol dalwaya'}
              </h3>
              <button onClick={() => setIsAddModalOpen(false)} className="p-2 -mr-1 text-slate-400 hover:text-slate-200 rounded-xl hover:bg-[#102638]" aria-label="Band karein">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form noValidate onSubmit={handleSaveRefill} className="space-y-4 px-4 sm:px-5 py-4" style={{ paddingBottom: 'max(calc(env(safe-area-inset-bottom, 0px) + 1rem), 1rem)' }}>
              {formError && (
                <div role="alert" className="p-3 bg-rose-950/40 border border-rose-500/40 rounded-xl text-rose-300 text-sm flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <div className="flex-1 font-semibold">{formError}</div>
                </div>
              )}

              <div>
                <label htmlFor="petrol-amount" className="block text-sm font-medium text-slate-300 mb-1">Kitne rupay ka</label>
                <input
                  id="petrol-amount"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  placeholder="1000"
                  value={amountPaid}
                  onChange={(e) => { setAmountPaid(e.target.value); setFormError(null); }}
                  className={`${inputClass} text-xl font-bold`}
                  autoFocus={!editingRefill}
                />
                <div className="grid grid-cols-4 gap-2 mt-2">
                  {[500, 1000, 1500, 2000].map(v => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => { setAmountPaid(String(v)); setFormError(null); }}
                      className={`py-2 rounded-lg text-sm font-semibold border ${amountNum === v ? 'bg-[#18E6BE]/15 text-[#18E6BE] border-[#18E6BE]/50' : 'bg-[#102638] text-slate-300 border-slate-700'}`}
                    >
                      {formatNumber(v, 0)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="petrol-meter" className="block text-sm font-medium text-slate-300 mb-1">Bike ka meter (km)</label>
                <div className="relative">
                  <Gauge className="w-5 h-5 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="petrol-meter"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    placeholder={previousOdoSuggestion ? String(previousOdoSuggestion) : '12400'}
                    value={odometerReading}
                    onChange={(e) => { setOdometerReading(e.target.value); setFormError(null); }}
                    className={`${inputClass} pl-10 text-xl font-bold`}
                  />
                </div>
                {kmSinceLast !== null ? (
                  <p className="mt-2 px-3 py-2.5 rounded-xl bg-[#18E6BE]/10 text-sm text-[#18E6BE]" aria-live="polite">
                    Pichla petrol <strong className="text-base">{formatNumber(kmSinceLast, 0)} km</strong> chala
                  </p>
                ) : previousOdoSuggestion > 0 && !editingRefill && (
                  <p className="mt-1.5 text-xs text-slate-400">Pichli dafa meter {formatNumber(previousOdoSuggestion, 0)} tha</p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowMore(v => !v)}
                aria-expanded={showMore}
                className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-[#071724] border border-slate-800 text-sm text-slate-300"
              >
                <span className="truncate">
                  {date === getTodayLocalDateStr() ? 'Aaj' : refillDate(date)} · rate Rs {pricePerLitre || '—'}
                </span>
                <span className="flex items-center gap-1 shrink-0 text-slate-400">
                  Badlein <ChevronDown className={`w-4 h-4 transition-transform ${showMore ? 'rotate-180' : ''}`} />
                </span>
              </button>
              {showMore && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="petrol-date" className="block text-xs font-medium text-slate-300 mb-1">Tareekh</label>
                      <input id="petrol-date" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className={inputClass} />
                    </div>
                    <div>
                      <label htmlFor="petrol-rate" className="block text-xs font-medium text-slate-300 mb-1">Rate per litre</label>
                      <input
                        id="petrol-rate"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        value={pricePerLitre}
                        onChange={(e) => { setPricePerLitre(e.target.value); setFormError(null); }}
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="petrol-note" className="block text-xs font-medium text-slate-300 mb-1">Note</label>
                    <input id="petrol-note" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-1">
                {editingRefill && (
                  <button
                    type="button"
                    onClick={() => handleDeleteRefill(editingRefill)}
                    className="px-4 py-3 bg-[#102638] text-rose-300 rounded-xl border border-slate-700"
                    aria-label="Entry delete karein"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                )}
                <button type="submit" className="flex-1 py-3 bg-[#18E6BE] hover:bg-[#23F2CB] text-slate-950 font-bold rounded-xl text-base">
                  Save karein
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
