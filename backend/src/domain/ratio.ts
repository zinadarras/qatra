/**
 * Quality ratio, exactly as defined in the QATRA document §2.6:
 *
 *     ratio = floral water obtained (kg) / flowers distilled (kg)
 *
 * It is an INDICATIVE traceability / process-quality indicator, never a
 * purity certificate. No quality thresholds are applied here: the document
 * does not give product ranges (they will come from field data).
 *
 * Bump RATIO_FORMULA_VERSION if the definition ever changes; every stored
 * ratio records the version that produced it.
 */
export const RATIO_FORMULA_VERSION = 1;
export const RATIO_DECIMALS = 4;

export class RatioInputError extends Error {}

/**
 * Computes the ratio from weights in whole grams (the device unit, and the
 * DB precision of 0.001 kg) using integer arithmetic, rounded half-up to
 * 4 decimals. Returns a decimal string, e.g. "1.1260", to store in NUMERIC
 * without floating-point drift.
 */
export function computeRatio(floralWaterGrams: number, flowerGrams: number): string {
  if (!Number.isSafeInteger(flowerGrams) || flowerGrams <= 0) {
    throw new RatioInputError('flower weight must be greater than zero');
  }
  if (!Number.isSafeInteger(floralWaterGrams) || floralWaterGrams <= 0) {
    throw new RatioInputError('floral water weight must be greater than zero');
  }
  const scale = 10 ** RATIO_DECIMALS;
  // round half-up of (water / flowers) * scale, in integers
  const scaled = Math.floor((floralWaterGrams * scale * 2 + flowerGrams) / (flowerGrams * 2));
  const intPart = Math.floor(scaled / scale);
  const frac = String(scaled % scale).padStart(RATIO_DECIMALS, '0');
  return `${intPart}.${frac}`;
}
