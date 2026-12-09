import { describe, expect, it } from 'vitest';
import { checkRatio } from '../../src/domain/dilution.js';

const noRange = { min: null, max: null };
const noHistory = { batches: 0, mean: null, sd: null };

describe('"to check" ratio flag (§2.6)', () => {
  it("flags a ratio outside the product's range, both ways", () => {
    expect(checkRatio(1.6, { min: null, max: 1.5 }, noHistory)).toEqual({ flagged: true, reason: 'above_range', high: true });
    expect(checkRatio(0.7, { min: 0.8, max: 1.5 }, noHistory)).toEqual({ flagged: true, reason: 'below_range', high: false });
    expect(checkRatio(1.5, { min: 0.8, max: 1.5 }, noHistory).flagged).toBe(false); // on the edge: inside
    expect(checkRatio(0.8, { min: 0.8, max: 1.5 }, noHistory).flagged).toBe(false);
  });

  it('flags a ratio more than 2.5 SD from her own history, only from 5 batches', () => {
    const h = { batches: 5, mean: 1.1, sd: 0.04 }; // 2.5 SD = 0.10
    expect(checkRatio(1.21, noRange, h)).toEqual({ flagged: true, reason: 'above_usual', high: true });
    expect(checkRatio(0.99, noRange, h)).toEqual({ flagged: true, reason: 'below_usual', high: false });
    expect(checkRatio(1.2, noRange, h).flagged).toBe(false); // exactly 2.5 SD: not "more than"
    expect(checkRatio(1.21, noRange, { ...h, batches: 4 }).flagged).toBe(false);
  });

  it('the range is checked first; without range, history or ratio nothing is flagged', () => {
    expect(checkRatio(1.6, { min: null, max: 1.5 }, { batches: 9, mean: 1.6, sd: 0.01 }).reason).toBe('above_range');
    expect(checkRatio(9, noRange, noHistory).flagged).toBe(false);
    expect(checkRatio(null, { min: 1, max: 1.5 }, { batches: 9, mean: 1.1, sd: 0.01 }).flagged).toBe(false);
  });
});
