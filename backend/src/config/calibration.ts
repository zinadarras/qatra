/**
 * Business values in one place. Most are NOT given by the project document:
 * those are marked UNCALIBRATED and are starting hypotheses taken from the reference
 * implementation (tsyp14_wie_challenge, marked "À CALIBRER" there) and must be
 * replaced by values measured with the producers. Anything computed from them
 * is shown as indicative, never as a verdict. Change them here only.
 */
export const CALIBRATION = {
  /**
   * Bottling limit: millilitres of floral water that may be bottled per kg weighed.
   * Reference: kg × 1000 × 1.02 (density ≈ 1 plus 2 % tolerance). UNCALIBRATED.
   */
  bottlingMlPerKgMax: 1020,

  /** Bottle sizes offered when bottling (ml). Fig. 4 shows 1000 ml; others from the reference. UNCALIBRATED. */
  bottleSizesMl: [250, 500, 1000] as const,

  /** "Keep some for the season": advise it when a demand peak starts within this many days. Given by the document (§2.6: "within 45 days before one"). */
  peakKeepWindowDays: 45,

  /** Search-interest index (1 = yearly average) from which a month counts as strong. Reference: 1.3. UNCALIBRATED. */
  trendStrongIndex: 1.3,

  /** Souk prices older than this are not shown (days). Given by the document (§2.6: "price per litre over 60 days"). */
  soukPriceWindowDays: 60,

  /**
   * A souk's price is shown to others only when it comes from at least this many
   * producers (privacy: one producer's own prices are not shown to the others). QATRA decision. UNCALIBRATED.
   */
  soukPriceMinProducers: 2,

  /** Public prices older than this many years are not shown. Not in the reference (it used a model). UNCALIBRATED. */
  publicPriceMaxAgeYears: 3,

  /** Field survey: a channel's survey price is shown once this many sales support it. Given by the document (§2.6: "once 3 sales support it"). */
  surveyChannelMinSales: 3,

  /** Field survey: a (souk, day) enters the calendar when this many surveyed producers cite it. Given by the document (§2.6: "at least 2"). */
  surveySoukMinProducers: 2,

  /** Field survey: such a souk day stays "to confirm" until this many producers cite it. Reference: 3 (souks_enquete.py). UNCALIBRATED. */
  surveySoukConfirmedProducers: 3,

  /** How far ahead the selling calendar looks (days). Reference: 120. UNCALIBRATED. */
  calendarHorizonDays: 120,

  /** Shop: at most this many orders from one phone number per window (against bursts). Reference: 5 per hour. UNCALIBRATED. */
  shopOrdersPerPhoneMax: 5,
  shopOrdersPerPhoneWindowMinutes: 60,
} as const;

export type BottleSize = (typeof CALIBRATION.bottleSizesMl)[number];
