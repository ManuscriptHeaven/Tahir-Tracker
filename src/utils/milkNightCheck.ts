/** Hour (local time) when the nightly "did the milk come?" check starts. */
export const MILK_CHECK_HOUR = 22;

const CONFIRMED_KEY = 'milkNightCheck:confirmedDate';
const SNOOZE_KEY = 'milkNightCheck:snoozeUntil';

export interface MilkCheckState {
  /** Local date (YYYY-MM-DD) whose milk was already confirmed. */
  confirmedDate: string | null;
  /** Epoch ms until which the pop-up stays hidden after "Baad mein". */
  snoozeUntil: number;
}

/** The pop-up shows from 10 PM until midnight, once per day, unless snoozed or every person was already marked. */
export function shouldShowMilkCheck(
  now: Date,
  today: string,
  state: MilkCheckState,
  allMarkedToday: boolean
): boolean {
  if (now.getHours() < MILK_CHECK_HOUR) return false;
  if (allMarkedToday) return false;
  if (state.confirmedDate === today) return false;
  return now.getTime() >= state.snoozeUntil;
}

/** Milliseconds until the next 10 PM, so an open app can show the pop-up on time. */
export function msUntilMilkCheck(now: Date): number {
  const next = new Date(now);
  next.setHours(MILK_CHECK_HOUR, 0, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

export function readMilkCheckState(storage: Pick<Storage, 'getItem'> | undefined): MilkCheckState {
  try {
    return {
      confirmedDate: storage?.getItem(CONFIRMED_KEY) ?? null,
      snoozeUntil: Number(storage?.getItem(SNOOZE_KEY) || 0) || 0
    };
  } catch {
    return { confirmedDate: null, snoozeUntil: 0 };
  }
}

export function saveMilkCheckConfirmed(storage: Pick<Storage, 'setItem'> | undefined, today: string) {
  try { storage?.setItem(CONFIRMED_KEY, today); } catch { /* storage unavailable */ }
}

export function saveMilkCheckSnooze(storage: Pick<Storage, 'setItem'> | undefined, until: number) {
  try { storage?.setItem(SNOOZE_KEY, String(until)); } catch { /* storage unavailable */ }
}
