/**
 * Weights travel as kilograms in the REST API (what the producer sees) and as
 * whole grams from devices (HX711 integer readings). Internally everything is
 * converted to whole grams = the DB precision numeric(9,3) kg.
 */
export class WeightInputError extends Error {}

/** kg (max 3 decimals) → whole grams. Throws on non-positive, too precise or above `maxKg`. */
export function kgToGrams(kg: number, maxKg: number): number {
  if (typeof kg !== 'number' || !Number.isFinite(kg)) throw new WeightInputError('weight must be a number');
  if (kg <= 0) throw new WeightInputError('weight must be greater than zero');
  if (kg > maxKg) throw new WeightInputError(`weight must not exceed ${maxKg} kg`);
  const grams = Math.round(kg * 1000);
  if (Math.abs(grams - kg * 1000) > 1e-6) throw new WeightInputError('weight has more than 3 decimals');
  return grams;
}

/** Whole grams → kg decimal string for NUMERIC(9,3). */
export function gramsToKgString(grams: number): string {
  const sign = grams < 0 ? '-' : '';
  const g = Math.abs(grams);
  return `${sign}${Math.floor(g / 1000)}.${String(g % 1000).padStart(3, '0')}`;
}

/** NUMERIC kg string from Postgres → whole grams. */
export function kgStringToGrams(kg: string): number {
  return Math.round(Number(kg) * 1000);
}
