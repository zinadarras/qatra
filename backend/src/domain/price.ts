/**
 * Price suggestion, as in the QATRA document §2.6:
 *
 *   Price: median of reference prices over the last 7 days, +5 % for a
 *   concentrated batch, +20 % during a demand peak, given as a ±10 % range,
 *   never below production cost × 1.10.
 *
 * Reading of the undefined parts (reference implementation, recommendation.py):
 * - the two increases add up (both: +25 %), they do not multiply;
 * - "concentrated": the batch's ratio lies in the lowest third of the
 *   product's ratio range (the range the admin sets for the "to check" flag);
 *   no range, or a ratio outside it → not concentrated;
 * - the floor also holds for the low end of the range.
 * All amounts in millimes (integers). Indicative: she decides her price.
 */
export const PRICE_WINDOW_DAYS = 7;
export const CONCENTRATED_INCREASE = 0.05;
export const PEAK_INCREASE = 0.2;
export const RANGE_SPREAD = 0.1;
export const COST_FLOOR_FACTOR = 1.1;

/** Prices are given to the nearest 100 millimes (0.1 TND), as on a souk. */
const round100 = (m: number) => Math.round(m / 100) * 100;

export function isConcentrated(ratio: number | null, range: { min: number | null; max: number | null }): boolean | null {
  if (range.min === null || range.max === null) return null; // cannot tell
  if (ratio === null) return null;
  if (ratio < range.min || ratio > range.max) return false;
  return ratio <= range.min + (range.max - range.min) / 3;
}

export interface PriceInput {
  referencePerLitre: number; // median of the last 7 days (millimes per litre)
  concentrated: boolean;
  peak: boolean;
  costPerLitre: number | null; // production cost (millimes per litre); null = not set by the admin
}

export interface PriceRange {
  low: number;
  mid: number;
  high: number;
  floor: number | null;
  /** true when the floor raised the suggestion */
  floorApplied: boolean;
}

export function suggestPrice(i: PriceInput, litres = 1): PriceRange {
  const factor = 1 + (i.concentrated ? CONCENTRATED_INCREASE : 0) + (i.peak ? PEAK_INCREASE : 0);
  // The floor is rounded UP, so rounding never takes a price below it.
  const floor = i.costPerLitre === null ? null : Math.ceil((i.costPerLitre * COST_FLOOR_FACTOR * litres) / 100) * 100;
  const raw = round100(i.referencePerLitre * factor * litres);
  const mid = floor === null ? raw : Math.max(raw, floor);
  const low = floor === null ? round100(mid * (1 - RANGE_SPREAD)) : Math.max(round100(mid * (1 - RANGE_SPREAD)), floor);
  return { low, mid, high: round100(mid * (1 + RANGE_SPREAD)), floor, floorApplied: floor !== null && floor > raw };
}
