import React, { useEffect, useState } from 'react';
import { Check, ChevronRight, Minus, Plus, X as XIcon } from 'lucide-react';
import { MilkConsumer, MilkDailyLog } from '../../types';
import { formatCurrency } from '../../utils/formatters';
import { db } from '../../db/db';
import { isMilkDayActive } from '../../utils/milkCalculations';

export type MilkDayState = { kg: number; status: 'supplied' | 'missed' | 'custom'; marked: boolean };

/** What a person got on a day: their log if one exists, otherwise the daily quota. */
export function getMilkDayState(consumer: MilkConsumer, log: MilkDailyLog | undefined): MilkDayState {
  const kg = log ? Number(log.actualKg) : Number(consumer.defaultDailyKg);
  const isCustom = log?.status === 'custom';
  const isMissed = log?.status === 'missed' || (!isCustom && kg === 0);
  return {
    kg: isMissed ? 0 : kg,
    status: isMissed ? 'missed' : isCustom ? 'custom' : 'supplied',
    marked: Boolean(log)
  };
}

/** Status for a typed amount: 0 = missed, quota = supplied, anything else = custom. */
export function statusForKg(consumer: MilkConsumer, kg: number): MilkDayState['status'] {
  if (kg <= 0) return 'missed';
  return kg === Number(consumer.defaultDailyKg) ? 'supplied' : 'custom';
}

/** Saves a typed / stepped amount for one person and day. */
export async function saveMilkKg(dateStr: string, consumer: MilkConsumer, kg: number, ratePerKg: number) {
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
}

const formatKg = (kg: number) => String(parseFloat(kg.toFixed(2)));

interface MilkPersonEntryProps {
  consumer: MilkConsumer;
  state: MilkDayState;
  onSetKg: (kg: number) => void;
  /** Smaller step for people with small quotas. */
  step?: number;
}

/** One person's row: name, kg stepper with a typed amount, and Pura / Nahi aaya shortcuts. */
export const MilkPersonEntry: React.FC<MilkPersonEntryProps> = ({ consumer, state, onSetKg, step = 0.5 }) => {
  const [text, setText] = useState(formatKg(state.kg));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setText(formatKg(state.kg));
  }, [state.kg, editing]);

  const commit = (value: string) => {
    const parsed = parseFloat(value);
    const kg = !isNaN(parsed) && parsed >= 0 ? parseFloat(parsed.toFixed(2)) : state.kg;
    setText(formatKg(kg));
    if (kg !== state.kg || !state.marked) onSetKg(kg);
  };

  const bump = (delta: number) => {
    const kg = Math.max(0, parseFloat((state.kg + delta).toFixed(2)));
    setText(formatKg(kg));
    onSetKg(kg);
  };

  const quota = Number(consumer.defaultDailyKg);
  const tone = state.status === 'missed'
    ? 'border-rose-500/40 bg-rose-950/20'
    : state.status === 'custom'
    ? 'border-cyan-500/40 bg-cyan-950/20'
    : 'border-slate-800 bg-[#071724]';

  return (
    <div className={`rounded-2xl border p-3 ${tone}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="font-bold text-slate-100 text-sm truncate">{consumer.name}</div>
          <div className="text-[11px] text-slate-400">
            Roz {formatKg(quota)} kg
            {state.status === 'missed' && <span className="text-rose-300 font-semibold"> · Nahi aaya</span>}
            {state.status === 'custom' && (
              <span className="text-cyan-300 font-semibold">
                {' '}· {state.kg > quota ? `+${formatKg(state.kg - quota)}` : `-${formatKg(quota - state.kg)}`} kg
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-label={`${consumer.name} kam karein`}
            onClick={() => bump(-step)}
            disabled={state.kg <= 0}
            className="w-10 h-10 rounded-xl bg-[#102638] border border-slate-700 text-slate-200 flex items-center justify-center active:scale-95 disabled:opacity-40"
          >
            <Minus className="w-4 h-4" />
          </button>
          <label className="relative">
            <span className="sr-only">{consumer.name} kg</span>
            <input
              type="text"
              inputMode="decimal"
              value={text}
              onFocus={(e) => { setEditing(true); e.target.select(); }}
              onChange={(e) => setText(e.target.value.replace(/[^0-9.]/g, ''))}
              onBlur={(e) => { setEditing(false); commit(e.target.value); }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              className="w-16 h-10 pr-6 pl-1 bg-[#071724] border border-cyan-500/40 rounded-xl text-base font-bold text-slate-100 text-center focus:outline-none focus:border-cyan-300"
            />
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-500 pointer-events-none">kg</span>
          </label>
          <button
            type="button"
            aria-label={`${consumer.name} zyada karein`}
            onClick={() => bump(step)}
            className="w-10 h-10 rounded-xl bg-[#102638] border border-slate-700 text-slate-200 flex items-center justify-center active:scale-95"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 mt-2.5">
        <button
          type="button"
          onClick={() => onSetKg(quota)}
          className={`h-9 rounded-xl text-xs font-bold flex items-center justify-center gap-1 border transition-colors ${
            state.status === 'supplied'
              ? 'bg-teal-500/20 text-teal-200 border-teal-500/50'
              : 'bg-[#0B1D2C] text-slate-300 border-slate-700'
          }`}
        >
          <Check className="w-3.5 h-3.5" /> Pura ({formatKg(quota)} kg)
        </button>
        <button
          type="button"
          onClick={() => onSetKg(0)}
          className={`h-9 rounded-xl text-xs font-bold flex items-center justify-center gap-1 border transition-colors ${
            state.status === 'missed'
              ? 'bg-rose-500/20 text-rose-200 border-rose-500/50'
              : 'bg-[#0B1D2C] text-slate-300 border-slate-700'
          }`}
        >
          <XIcon className="w-3.5 h-3.5" /> Nahi aaya
        </button>
      </div>
    </div>
  );
};

interface MilkDayRowProps {
  dayLabel: string;
  weekday: string;
  isToday: boolean;
  /** Days after today are dimmed: nothing has been delivered yet. */
  isFuture?: boolean;
  people: { consumer: MilkConsumer; state: MilkDayState | null }[];
  ratePerKg: number;
  onOpen: () => void;
}

/** Phone row in the month list: date, a chip per person, and the day's total. */
export const MilkDayRow: React.FC<MilkDayRowProps> = ({ dayLabel, weekday, isToday, isFuture = false, people, ratePerKg, onOpen }) => {
  const totalKg = people.reduce((sum, p) => sum + (p.state ? p.state.kg : 0), 0);
  const hasChange = people.some(p => p.state && p.state.status !== 'supplied');

  return (
    <button
      type="button"
      onClick={onOpen}
      className={`w-full text-left flex items-center gap-3 px-3 py-2.5 transition-colors active:bg-[#102638] ${
        isToday ? 'bg-[#102638]/70' : ''
      } ${isFuture ? 'opacity-40 grayscale' : ''}`}
    >
      <div className="w-11 shrink-0 text-center">
        <div className={`text-lg font-black leading-none ${isToday ? 'text-[#18E6BE]' : 'text-slate-100'}`}>{dayLabel}</div>
        <div className="text-[10px] text-slate-500 font-semibold uppercase mt-0.5">{isToday ? 'Aaj' : weekday}</div>
      </div>

      <div className="flex-1 min-w-0 flex flex-wrap gap-1">
        {people.map(({ consumer, state }) => {
          if (!state) {
            return (
              <span key={consumer.id} className="px-1.5 py-0.5 rounded-md text-[11px] text-slate-500 border border-slate-800">
                {consumer.name}: —
              </span>
            );
          }
          const tone = state.status === 'missed'
            ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
            : state.status === 'custom'
            ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
            : 'bg-teal-500/10 text-teal-300/90 border-teal-500/20';
          return (
            <span key={consumer.id} className={`px-1.5 py-0.5 rounded-md text-[11px] font-semibold border max-w-full truncate ${tone}`}>
              {consumer.name} {state.status === 'missed' ? '✕' : formatKg(state.kg)}
            </span>
          );
        })}
      </div>

      <div className="text-right shrink-0">
        <div className={`text-sm font-bold ${hasChange ? 'text-cyan-200' : 'text-slate-100'}`}>{formatKg(totalKg)} kg</div>
        <div className="text-[10px] text-slate-500">{formatCurrency(totalKg * ratePerKg).replace(/\s*PKR$/, '')}</div>
      </div>
      <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
    </button>
  );
};
