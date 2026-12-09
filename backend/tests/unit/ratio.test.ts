import { describe, expect, it } from 'vitest';
import { computeRatio, RatioInputError } from '../../src/domain/ratio.js';

describe('quality ratio = floral water (kg) / flowers distilled (kg)', () => {
  it.each([
    [10_000, 10_000, '1.0000'],
    [11_260, 10_000, '1.1260'],   // the value shown on the QR page in the document (Fig. 4)
    [1_000, 3_000, '0.3333'],
    [2_000, 3_000, '0.6667'],     // half-up rounding
    [12_345, 10_000, '1.2345'],
    [1, 3, '0.3333'],
    [3, 1, '3.0000'],
    [999_999, 1, '999999.0000'],
  ])('water %i g / flowers %i g = %s', (water, flowers, expected) => {
    expect(computeRatio(water, flowers)).toBe(expected);
  });

  it('rounds exactly half up', () => {
    // 1 / 16 = 0.0625 exactly; 1 / 32 = 0.03125 → 0.0313
    expect(computeRatio(1, 32)).toBe('0.0313');
  });

  it.each([[0], [-5], [1.5], [Number.NaN]])('rejects flower weight %s', (flowers) => {
    expect(() => computeRatio(1000, flowers)).toThrow(RatioInputError);
  });

  it.each([[0], [-1], [2.5]])('rejects floral water weight %s', (water) => {
    expect(() => computeRatio(water, 1000)).toThrow(RatioInputError);
  });
});
