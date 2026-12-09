/**
 * "To check" flag on the ratio, as in the QATRA document §2.6:
 *
 *   A batch is flagged "to check" when the ratio leaves the product's range or
 *   lies more than 2.5 standard deviations from the producer's own history
 *   (at least 5 batches); a high ratio suggests added water. The flag is
 *   indicative, never a certificate.
 *
 * The product range (`product_types.ratio_min/max`) is not given by the
 * document: entered by the admin from field data, no default (no range, no
 * range flag). The own-history rule is fully given (2.5 SD, 5 batches).
 * Shown to the producer herself only, never to buyers.
 */
export const OWN_HISTORY_MIN_BATCHES = 5;
export const OWN_HISTORY_MAX_SD = 2.5;

export type RatioCheckReason = 'above_range' | 'below_range' | 'above_usual' | 'below_usual';

export interface OwnHistory {
  /** her other complete batches of the same product */
  batches: number;
  mean: number | null;
  /** sample standard deviation */
  sd: number | null;
}

export interface RatioCheck {
  flagged: boolean;
  reason: RatioCheckReason | null;
  /** true when the ratio is higher than expected (possible added water) */
  high: boolean;
}

const OK: RatioCheck = { flagged: false, reason: null, high: false };

export function checkRatio(
  ratio: number | null,
  range: { min: number | null; max: number | null },
  history: OwnHistory,
): RatioCheck {
  if (ratio === null) return OK;
  // 1. The product's range, when the admin has set it.
  if (range.max !== null && ratio > range.max) return { flagged: true, reason: 'above_range', high: true };
  if (range.min !== null && ratio < range.min) return { flagged: true, reason: 'below_range', high: false };
  // 2. Her own history: at least 5 other complete batches of this product.
  if (history.batches >= OWN_HISTORY_MIN_BATCHES && history.mean !== null && history.sd !== null) {
    const distance = Math.abs(ratio - history.mean);
    if (distance > OWN_HISTORY_MAX_SD * history.sd) {
      return { flagged: true, reason: ratio > history.mean ? 'above_usual' : 'below_usual', high: ratio > history.mean };
    }
  }
  return OK;
}
