import { describe, expect, it } from 'vitest';
import { gramsToKgString, kgStringToGrams, kgToGrams, WeightInputError } from '../../src/domain/weight.js';

describe('weight conversion', () => {
  it.each([
    [12.5, 12_500],
    [0.001, 1],
    [10.123, 10_123],
    [1000, 1_000_000],
    [0.1 + 0.2, 300], // float noise is absorbed
  ])('%s kg → %i g', (kg, g) => {
    expect(kgToGrams(kg, 1000)).toBe(g);
  });

  it.each([[0], [-1], [1000.001], [1.2345], [Number.NaN], [Number.POSITIVE_INFINITY]])('rejects %s kg', (kg) => {
    expect(() => kgToGrams(kg, 1000)).toThrow(WeightInputError);
  });

  it('round-trips through the NUMERIC string form', () => {
    expect(gramsToKgString(12_500)).toBe('12.500');
    expect(gramsToKgString(7)).toBe('0.007');
    expect(kgStringToGrams('12.500')).toBe(12_500);
    expect(kgStringToGrams('0.007')).toBe(7);
  });
});
