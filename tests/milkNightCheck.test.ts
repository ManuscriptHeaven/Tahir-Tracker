import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { msUntilMilkCheck, readMilkCheckState, shouldShowMilkCheck } from '../src/utils/milkNightCheck.ts';

const at = (h: number, m = 0) => new Date(2026, 11, 4, h, m);
const fresh = { confirmedDate: null, snoozeUntil: 0 };

describe('milk night check', () => {
  it('shows only from 10 PM', () => {
    assert.equal(shouldShowMilkCheck(at(21, 59), '2026-12-04', fresh, false), false);
    assert.equal(shouldShowMilkCheck(at(22, 0), '2026-12-04', fresh, false), true);
    assert.equal(shouldShowMilkCheck(at(23, 50), '2026-12-04', fresh, false), true);
  });

  it('stays hidden once today is confirmed or everyone is already marked', () => {
    assert.equal(shouldShowMilkCheck(at(22), '2026-12-04', { confirmedDate: '2026-12-04', snoozeUntil: 0 }, false), false);
    assert.equal(shouldShowMilkCheck(at(22), '2026-12-05', { confirmedDate: '2026-12-04', snoozeUntil: 0 }, false), true);
    assert.equal(shouldShowMilkCheck(at(22), '2026-12-04', fresh, true), false);
  });

  it('respects "Baad mein" snooze', () => {
    const snoozed = { confirmedDate: null, snoozeUntil: at(22, 30).getTime() };
    assert.equal(shouldShowMilkCheck(at(22, 10), '2026-12-04', snoozed, false), false);
    assert.equal(shouldShowMilkCheck(at(22, 30), '2026-12-04', snoozed, false), true);
  });

  it('counts down to the next 10 PM', () => {
    assert.equal(msUntilMilkCheck(at(21, 0)), 60 * 60 * 1000);
    assert.equal(msUntilMilkCheck(at(22, 0)), 24 * 60 * 60 * 1000);
  });

  it('reads defaults when storage is missing or broken', () => {
    assert.deepEqual(readMilkCheckState(undefined), fresh);
    assert.deepEqual(readMilkCheckState({ getItem: () => { throw new Error('blocked'); } }), fresh);
  });
});
