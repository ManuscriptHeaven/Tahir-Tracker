import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCheck, Milk, X as XIcon } from 'lucide-react';
import { db } from '../../db/db';
import { getTodayLocalDateStr } from '../../utils/dateTime';
import { formatDate } from '../../utils/formatters';
import { isMilkDayActive } from '../../utils/milkCalculations';
import {
  msUntilMilkCheck,
  readMilkCheckState,
  saveMilkCheckConfirmed,
  saveMilkCheckSnooze,
  shouldShowMilkCheck
} from '../../utils/milkNightCheck';
import { scheduleMilkReminder } from '../../services/milkReminder';
import { MilkPersonEntry, getMilkDayState, saveMilkKg } from './MilkEntryUi';

const storage = typeof window !== 'undefined' ? window.localStorage : undefined;
const SNOOZE_MS = 30 * 60 * 1000;

/**
 * Nightly 10 PM check: "Aaj doodh pura aaya ya kam?"
 * Shows in the app after 10 PM until today's milk is confirmed, and schedules a
 * daily phone notification on the Android app.
 */
export const MilkNightCheck: React.FC<{ onOpenMilk?: () => void }> = ({ onOpenMilk }) => {
  const [today, setToday] = useState(getTodayLocalDateStr());
  const [tick, setTick] = useState(0);
  const [isOpen, setIsOpen] = useState(false);

  const settings = useLiveQuery(() => db.settings.toArray());
  const consumers = useLiveQuery(() => db.milk_consumers.filter(c => c.active).toArray());
  const todayLogs = useLiveQuery(() => db.milk_logs.where('date').equals(today).toArray(), [today]);

  const milkEnabled = !settings?.[0]?.enabledModules || settings[0].enabledModules.includes('milk');
  const ratePerKg = settings?.[0]?.milkDefaultRate || 260;
  const activeToday = (consumers || []).filter(c => isMilkDayActive(c, today));
  const hasPeople = activeToday.length > 0;

  // Phone notification at 10 PM (Android app only). Tapping it opens this pop-up.
  useEffect(() => {
    if (!milkEnabled || !hasPeople) return;
    let cleanup = () => {};
    scheduleMilkReminder(() => {
      setIsOpen(true);
      onOpenMilk?.();
    }).then(fn => { cleanup = fn; });
    return () => cleanup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [milkEnabled, hasPeople]);

  // Wake up at 10 PM (and every few minutes after) while the app stays open.
  useEffect(() => {
    const wait = Math.min(msUntilMilkCheck(new Date()), 5 * 60 * 1000);
    const timer = window.setTimeout(() => {
      setToday(getTodayLocalDateStr());
      setTick(t => t + 1);
    }, wait + 500);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setToday(getTodayLocalDateStr());
        setTick(t => t + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [tick]);

  const logById = new Map((todayLogs || []).map(l => [l.consumerId, l]));
  const ready = milkEnabled && Boolean(consumers && todayLogs) && hasPeople;
  const allMarked = activeToday.every(c => logById.has(c.id));
  const due = ready && shouldShowMilkCheck(new Date(), today, readMilkCheckState(storage), allMarked);

  // Once open, stay open while the person edits (marking everyone must not close it).
  useEffect(() => {
    if (due) setIsOpen(true);
  }, [due, tick]);

  if (!ready || !isOpen) return null;

  const close = () => setIsOpen(false);

  const confirm = async (allFull: boolean) => {
    if (allFull) {
      for (const c of activeToday) await saveMilkKg(today, c, Number(c.defaultDailyKg), ratePerKg);
    } else {
      // Save whatever is shown, so untouched people are recorded as their quota.
      for (const c of activeToday) {
        if (!logById.has(c.id)) await saveMilkKg(today, c, Number(c.defaultDailyKg), ratePerKg);
      }
    }
    saveMilkCheckConfirmed(storage, today);
    close();
  };

  const snooze = () => {
    saveMilkCheckSnooze(storage, Date.now() + SNOOZE_MS);
    close();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4 bg-black/75 backdrop-blur-sm">
      <div
        role="dialog"
        aria-label="Aaj ka doodh"
        className="bg-[#0B1D2C] w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 shadow-2xl border border-cyan-500/30 max-h-[88vh] flex flex-col pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#102638] border border-cyan-500/30 flex items-center justify-center text-[#18E6BE] shrink-0">
              <Milk className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-100 text-base leading-tight">Aaj doodh pura aaya?</h3>
              <p className="text-xs text-slate-400">{formatDate(today, 'short')} · Kam aaya ho to kg theek kar dein</p>
            </div>
          </div>
          <button onClick={snooze} aria-label="Baad mein" className="p-2 text-slate-400 hover:text-slate-200 rounded-xl hover:bg-[#102638] shrink-0">
            <XIcon className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => confirm(true)}
          className="mt-3 h-12 rounded-2xl bg-[#18E6BE] hover:bg-[#23F2CB] text-slate-950 text-sm font-bold flex items-center justify-center gap-2 shadow-md shadow-[#18E6BE]/20 active:scale-[0.99]"
        >
          <CheckCheck className="w-4 h-4" /> Haan, sab ka pura aaya
        </button>

        <p className="text-[11px] text-slate-400 mt-3 mb-2">Ya har banda ka doodh yahan theek karein:</p>
        <div className="flex-1 overflow-y-auto space-y-2">
          {activeToday.map(c => (
            <MilkPersonEntry
              key={c.id}
              consumer={c}
              state={getMilkDayState(c, logById.get(c.id))}
              onSetKg={(kg) => saveMilkKg(today, c, kg, ratePerKg)}
            />
          ))}
        </div>

        <div className="pt-3 mt-2 border-t border-slate-800 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={snooze}
            className="h-11 rounded-xl text-sm font-bold text-slate-300 bg-[#102638] border border-slate-700"
          >
            Baad mein
          </button>
          <button
            type="button"
            onClick={() => confirm(false)}
            className="h-11 rounded-xl text-sm font-bold text-teal-200 bg-teal-950/60 border border-teal-500/40"
          >
            Save karein
          </button>
        </div>
      </div>
    </div>
  );
};
