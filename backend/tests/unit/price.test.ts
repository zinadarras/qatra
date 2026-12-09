import { describe, expect, it } from 'vitest';
import { isConcentrated, suggestPrice } from '../../src/domain/price.js';

const base = { referencePerLitre: 20_000, concentrated: false, peak: false, costPerLitre: null };

describe('Price suggestion (§2.6)', () => {
  it('is the reference price ±10 %', () => {
    expect(suggestPrice(base)).toEqual({ low: 18_000, mid: 20_000, high: 22_000, floor: null, floorApplied: false });
  });

  it('adds 5 % for a concentrated batch, 20 % during a peak, 25 % for both', () => {
    expect(suggestPrice({ ...base, concentrated: true }).mid).toBe(21_000);
    expect(suggestPrice({ ...base, peak: true }).mid).toBe(24_000);
    expect(suggestPrice({ ...base, concentrated: true, peak: true }).mid).toBe(25_000);
  });

  it('never goes below production cost × 1.10, the low end included', () => {
    // cost 17 → floor 18.7: the low end (18) is raised to it
    expect(suggestPrice({ ...base, costPerLitre: 17_000 })).toEqual({ low: 18_700, mid: 20_000, high: 22_000, floor: 18_700, floorApplied: false });
    // cost 20 → floor 22: the suggestion itself is raised
    expect(suggestPrice({ ...base, costPerLitre: 20_000 })).toEqual({ low: 22_000, mid: 22_000, high: 24_200, floor: 22_000, floorApplied: true });
  });

  it('rounds to 0.1 TND, the floor rounded up so no price falls under it', () => {
    const r = suggestPrice({ ...base, referencePerLitre: 10_000, costPerLitre: 12_345 }); // floor 13.5795 → 13.6
    expect(r.floor).toBe(13_600);
    expect(r.low).toBeGreaterThanOrEqual(13_600);
    expect(suggestPrice({ ...base, referencePerLitre: 21_333 }).mid).toBe(21_300);
  });

  it('scales to a bottle size', () => {
    expect(suggestPrice({ ...base, costPerLitre: 10_000 }, 0.25)).toEqual({ low: 4_500, mid: 5_000, high: 5_500, floor: 2_800, floorApplied: false });
  });
});

describe('Concentrated batch: lowest third of the product range (reference rule)', () => {
  const range = { min: 0.9, max: 1.2 }; // lowest third: 0.9 – 1.0
  it('is concentrated in the lowest third only', () => {
    expect(isConcentrated(0.95, range)).toBe(true);
    expect(isConcentrated(1.0, range)).toBe(true);
    expect(isConcentrated(1.05, range)).toBe(false);
  });
  it('is not concentrated outside the range (that batch is "to check")', () => {
    expect(isConcentrated(0.8, range)).toBe(false);
    expect(isConcentrated(1.3, range)).toBe(false);
  });
  it('cannot tell without a full range or a ratio', () => {
    expect(isConcentrated(0.95, { min: 0.9, max: null })).toBeNull();
    expect(isConcentrated(null, range)).toBeNull();
  });
});
