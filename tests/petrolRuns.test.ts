import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculatePetrolIntervals, summarizeRefillRuns } from '../src/utils/petrolCalculations.ts';
import type { PetrolRefill } from '../src/types/index.ts';

const refill = (id: string, date: string, odometerReading: number, litres: number): PetrolRefill => ({
  id, date, odometerReading, litres, pricePerLitre: 250, totalCost: litres * 250,
  distanceTravelled: 0, mileageKmpl: 0, costPerKm: 0, createdAt: `${date}T10:00:00Z`
});
const summarize = (refills: PetrolRefill[]) => summarizeRefillRuns(calculatePetrolIntervals(refills));

describe('summarizeRefillRuns', () => {
  it('shows how far the last finished refill went, without any full tank', () => {
    const s = summarize([
      refill('a', '2026-12-01', 10000, 4),
      refill('b', '2026-12-06', 10160, 2),
      refill('c', '2026-12-09', 10240, 4)
    ]);
    assert.equal(s.lastRun?.id, 'b');
    assert.equal(s.lastRun?.distanceUntilNextRefill, 80);
    assert.equal(s.current?.id, 'c');
    assert.equal(s.totalKm, 240);
    assert.equal(s.avgKmPerRefill, 120);
    // The running refill's litres are not counted: 240 km on 6 L.
    assert.equal(s.kmPerLitre, 40);
  });

  it('has no run yet after the first refill, and handles no refills', () => {
    const first = summarize([refill('a', '2026-12-01', 10000, 4)]);
    assert.equal(first.lastRun, null);
    assert.equal(first.current?.id, 'a');
    assert.equal(first.kmPerLitre, 0);
    assert.equal(summarize([]).current, null);
  });
});
