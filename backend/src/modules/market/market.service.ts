import { z } from 'zod';
import { CALIBRATION } from '../../config/calibration.js';
import { SEARCH_TRENDS } from '../../data/searchTrends.js';
import { withProducerTx, withSystemTx } from '../../db/tx.js';
import { todayInTunisia } from '../../domain/dates.js';
import { millimesToTndString, numericToMillimes, tndToMillimes } from '../../domain/money.js';
import { isConcentrated, PRICE_WINDOW_DAYS, suggestPrice } from '../../domain/price.js';
import { PRODUCT_TYPES } from '../../domain/productTypes.js';
import { Errors } from '../../shared/errors.js';
import { surveyService } from '../survey/survey.service.js';
import {
  buildCalendar,
  marketKey,
  median,
  perLitre,
  sellOrKeepAdvice,
  type Advice,
  type CalendarEntry,
  type MarketEvent,
} from './market.logic.js';

const volume = z.number().int().refine((v) => (CALIBRATION.bottleSizesMl as readonly number[]).includes(v), {
  message: `one of ${CALIBRATION.bottleSizesMl.join(', ')}`,
});

export const ProductQuery = z.object({ product: z.enum(PRODUCT_TYPES) });

/** Price suggestion for a product, or for one of her batches (then the product is the batch's). */
export const PriceSuggestionQuery = z.union([
  z.object({ batch: z.uuid() }).strict(),
  z.object({ product: z.enum(PRODUCT_TYPES) }).strict(),
]);

export interface PriceSuggestionDto {
  product_type: string;
  today: string;
  batch_id: string | null;
  /** median of the souk prices of the last 7 days; null: not enough recent prices (no suggestion then) */
  reference: { median_per_litre_millimes: number; observations: number; window_days: number } | null;
  /** +5 %: the batch's ratio is in the lowest third of the product's range; null: no batch, or no range set */
  concentrated: boolean | null;
  /** +20 %: a demand peak under way */
  peak: { name_ar: string; name_fr: string; name_en: string } | null;
  /** production cost set by the admin (per litre); null: not set, so no floor */
  cost_per_litre_millimes: number | null;
  /** per litre, then per bottle size; null when there is no reference */
  per_litre: { low: number; mid: number; high: number; floor: number | null; floor_applied: boolean } | null;
  per_bottle: { volume_ml: number; low: number; mid: number; high: number }[];
}

/** "I saw the price at the souk": the price of ONE bottle of this size. */
export const PriceReportBody = z
  .object({
    product_type: z.enum(PRODUCT_TYPES),
    market_name: z.string().trim().min(2).max(80),
    volume_ml: volume,
    price_tnd: z.number().positive().max(10000),
  })
  .strict();
export type PriceReportInput = z.infer<typeof PriceReportBody>;

export interface SoukPriceDto {
  market_name: string;
  price_per_litre_millimes: number;
  observations: number;
  last_seen_on: string;
}

export interface PublicPriceDto {
  channel: 'direct' | 'fair' | 'online_shop' | 'supermarket';
  median_per_litre_millimes: number;
  min_per_litre_millimes: number;
  max_per_litre_millimes: number;
  observations: number;
  from_year: number;
  to_year: number;
  sources: string[];
}

/** Field survey (§2.6): a channel's median price per litre once enough sales support it. */
export interface SurveyChannelPriceDto {
  channel: 'souk' | 'maison' | 'intermediaire' | 'patissier' | 'magasin' | 'diaspora' | 'autre';
  median_per_litre_millimes: number;
  sales: number;
}

export interface WhereToSellDto {
  product_type: string;
  today: string;
  souk_prices: SoukPriceDto[];
  public_prices: PublicPriceDto[];
  survey_channel_prices: SurveyChannelPriceDto[];
  trends: null | { strong_months: number[]; top_regions: string[]; period: [string, string]; source: string };
  advice: Advice;
  calendar: CalendarEntry[];
}

interface Observation {
  market_name: string;
  producer_id: string | null;
  per_litre: number;
  on: string;
}

/**
 * Souk prices seen in the last weeks, from two real sources:
 * - prices producers reported ("I saw the price at the souk");
 * - her and other producers' closed souk days: one observation per day,
 *   product and bottle size (the price she entered), not one per bottle.
 * Privacy: a market is shown only when its prices come from at least
 * `soukPriceMinProducers` producers, or only from the producer asking.
 */
async function observations(product: string, today: string, days: number): Promise<Observation[]> {
  return withSystemTx(async (db) => {
    const reports = await db.query<{ market_name: string; producer_id: string | null; per_litre: string; on: string }>(
      `SELECT market_name, reporting_producer_id AS producer_id, price_per_litre_tnd::text AS per_litre,
              to_char(observed_on, 'YYYY-MM-DD') AS on
         FROM qatra.market_prices
        WHERE product_type = $1 AND observed_on > $2::date - $3::int`,
      [product, today, days],
    );
    const sales = await db.query<{ market_name: string; producer_id: string; price: string; volume_ml: number; on: string }>(
      `SELECT d.market_name, w.producer_id, min(s.price_tnd)::text AS price, bo.volume_ml,
              to_char(d.closed_at AT TIME ZONE 'Africa/Tunis', 'YYYY-MM-DD') AS on
         FROM qatra.sales s
         JOIN qatra.souk_days d ON d.id = s.souk_day_id
         JOIN qatra.workshops w ON w.id = d.workshop_id
         JOIN qatra.bottles bo ON bo.id = s.bottle_id
         JOIN qatra.distillation_batches b ON b.id = bo.batch_id
        WHERE b.product_type = $1 AND d.closed_at > ($2::date - $3::int)
        GROUP BY d.id, d.market_name, w.producer_id, bo.volume_ml, d.closed_at`,
      [product, today, days],
    );
    return [
      ...reports.rows.map((r) => ({ market_name: r.market_name, producer_id: r.producer_id, per_litre: numericToMillimes(r.per_litre), on: r.on })),
      ...sales.rows
        .filter((r) => numericToMillimes(r.price) > 0)
        .map((r) => ({ market_name: r.market_name, producer_id: r.producer_id, per_litre: perLitre(numericToMillimes(r.price), r.volume_ml), on: r.on })),
    ] satisfies Observation[];
  });
}

/** Privacy: prices are shared when they come from enough producers, or only from the one asking. */
function shareable(obs: Observation[], producerId: string): boolean {
  const producers = new Set(obs.map((o) => o.producer_id ?? 'unknown'));
  const onlyHers = producers.size === 1 && producers.has(producerId);
  return producers.size >= CALIBRATION.soukPriceMinProducers || onlyHers;
}

async function soukPrices(producerId: string, product: string, today: string): Promise<SoukPriceDto[]> {
  const rows = await observations(product, today, CALIBRATION.soukPriceWindowDays);
  const byMarket = new Map<string, Observation[]>();
  for (const o of rows) byMarket.set(marketKey(o.market_name), [...(byMarket.get(marketKey(o.market_name)) ?? []), o]);

  const out: SoukPriceDto[] = [];
  for (const obs of byMarket.values()) {
    if (!shareable(obs, producerId)) continue;
    const latest = obs.reduce((a, b) => (b.on > a.on ? b : a));
    out.push({
      market_name: latest.market_name.trim().replace(/\s+/g, ' '),
      price_per_litre_millimes: median(obs.map((o) => o.per_litre)),
      observations: obs.length,
      last_seen_on: latest.on,
    });
  }
  return out.sort((a, b) => b.price_per_litre_millimes - a.price_per_litre_millimes);
}

/** Published prices (press, online shops, supermarkets), recent years, per litre. */
async function publicPrices(producerId: string, product: string, today: string): Promise<PublicPriceDto[]> {
  const minYear = Number(today.slice(0, 4)) - CALIBRATION.publicPriceMaxAgeYears;
  const rows = await withProducerTx(producerId, async (db) =>
    (
      await db.query<{ channel: PublicPriceDto['channel']; volume_ml: number; price_tnd: string; year: number; source: string }>(
        `SELECT channel, volume_ml, price_tnd::text, year, source
           FROM qatra.public_price_observations
          WHERE product_type = $1 AND year >= $2
          ORDER BY channel`,
        [product, minYear],
      )
    ).rows,
  );
  const order: PublicPriceDto['channel'][] = ['direct', 'fair', 'online_shop', 'supermarket'];
  return order.flatMap((channel) => {
    const list = rows.filter((r) => r.channel === channel);
    if (!list.length) return [];
    const litres = list.map((r) => perLitre(numericToMillimes(r.price_tnd), r.volume_ml));
    return [
      {
        channel,
        median_per_litre_millimes: median(litres),
        min_per_litre_millimes: Math.min(...litres),
        max_per_litre_millimes: Math.max(...litres),
        observations: list.length,
        from_year: Math.min(...list.map((r) => r.year)),
        to_year: Math.max(...list.map((r) => r.year)),
        sources: [...new Set(list.map((r) => r.source))],
      },
    ];
  });
}

function trends(product: string): WhereToSellDto['trends'] {
  const index = SEARCH_TRENDS.monthIndex[product];
  if (!index || SEARCH_TRENDS.sparse[product]) return null;
  return {
    strong_months: Object.entries(index)
      .filter(([, v]) => v >= CALIBRATION.trendStrongIndex)
      .map(([m]) => Number(m))
      .sort((a, b) => a - b),
    top_regions: SEARCH_TRENDS.topRegions[product]?.slice(0, 3) ?? [],
    period: SEARCH_TRENDS.period[product]!,
    source: 'Google Trends (Tunisia)',
  };
}

export const marketService = {
  async whereToSell(producerId: string, product: string, today = todayInTunisia()): Promise<WhereToSellDto> {
    const events = await withProducerTx(producerId, async (db) =>
      (
        await db.query<MarketEvent>(
          `SELECT name_ar, name_fr, name_en, kind, place, weekday,
                  to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on,
                  note, to_confirm, cited_by
             FROM qatra.market_events`,
        )
      ).rows,
    );
    const monthIndex = SEARCH_TRENDS.sparse[product] ? null : (SEARCH_TRENDS.monthIndex[product] ?? null);
    return {
      product_type: product,
      today,
      souk_prices: await soukPrices(producerId, product, today),
      public_prices: await publicPrices(producerId, product, today),
      survey_channel_prices: (await surveyService.channelPrices(product)) as SurveyChannelPriceDto[],
      trends: trends(product),
      advice: sellOrKeepAdvice(events, today, monthIndex),
      calendar: buildCalendar(events, today),
    };
  },

  /**
   * §2.6 price: median of reference prices over the last 7 days, +5 % for a
   * concentrated batch, +20 % during a demand peak, ±10 %, never below
   * production cost × 1.10. Reference prices = the souk prices of the last
   * 7 days (her reports and closed souk days, all souks), with the same
   * privacy rule as souk prices. No recent price → no suggestion (no default).
   */
  async priceSuggestion(
    producerId: string,
    q: { product: string } | { batch: string },
    today = todayInTunisia(),
  ): Promise<PriceSuggestionDto> {
    const ctx = await withProducerTx(producerId, async (db) => {
      let product: string;
      let ratio: number | null = null;
      let batchId: string | null = null;
      if ('batch' in q) {
        const b = await db.query<{ id: string; product_type: string | null; ratio: string | null; status: string }>(
          'SELECT id, product_type, ratio::text, status FROM qatra.distillation_batches WHERE id = $1',
          [q.batch],
        );
        const row = b.rows[0];
        if (!row) throw Errors.notFound('Batch');
        if (row.status !== 'complete' || !row.product_type) throw Errors.conflict('BATCH_NOT_COMPLETE', 'err_batch_not_complete', 'The batch is not complete');
        product = row.product_type;
        ratio = row.ratio === null ? null : Number(row.ratio);
        batchId = row.id;
      } else product = q.product;
      const p = await db.query<{ ratio_min: string | null; ratio_max: string | null; cost: string | null }>(
        'SELECT ratio_min::text, ratio_max::text, cost_per_litre_tnd::text AS cost FROM qatra.product_types WHERE code = $1',
        [product],
      );
      const peaks = await db.query<{ name_ar: string; name_fr: string; name_en: string }>(
        `SELECT name_ar, name_fr, name_en FROM qatra.market_events
          WHERE kind = 'peak' AND starts_on <= $1::date AND coalesce(ends_on, starts_on) >= $1::date
          ORDER BY starts_on LIMIT 1`,
        [today],
      );
      const pt = p.rows[0]!;
      const range = { min: pt.ratio_min === null ? null : Number(pt.ratio_min), max: pt.ratio_max === null ? null : Number(pt.ratio_max) };
      return {
        product,
        batchId,
        concentrated: batchId === null ? null : isConcentrated(ratio, range),
        cost: pt.cost === null ? null : numericToMillimes(pt.cost),
        peak: peaks.rows[0] ?? null,
      };
    });

    const obs = await observations(ctx.product, today, PRICE_WINDOW_DAYS);
    const reference = obs.length && shareable(obs, producerId)
      ? { median_per_litre_millimes: median(obs.map((o) => o.per_litre)), observations: obs.length, window_days: PRICE_WINDOW_DAYS }
      : null;
    const input = (r: number) => ({ referencePerLitre: r, concentrated: ctx.concentrated === true, peak: ctx.peak !== null, costPerLitre: ctx.cost });
    const litre = reference ? suggestPrice(input(reference.median_per_litre_millimes)) : null;
    return {
      product_type: ctx.product,
      today,
      batch_id: ctx.batchId,
      reference,
      concentrated: ctx.concentrated,
      peak: ctx.peak,
      cost_per_litre_millimes: ctx.cost,
      per_litre: litre && { low: litre.low, mid: litre.mid, high: litre.high, floor: litre.floor, floor_applied: litre.floorApplied },
      per_bottle: reference
        ? CALIBRATION.bottleSizesMl.map((ml) => {
            const b = suggestPrice(input(reference.median_per_litre_millimes), ml / 1000);
            return { volume_ml: ml, low: b.low, mid: b.mid, high: b.high };
          })
        : [],
    };
  },

  /** Her report replaces her earlier one for the same product, market, size and day. */
  async reportPrice(producerId: string, input: PriceReportInput): Promise<{ price_per_litre_millimes: number; observed_on: string }> {
    let bottle: number;
    try {
      bottle = tndToMillimes(input.price_tnd);
    } catch {
      throw Errors.validation([{ path: 'price_tnd', message: 'at most 3 decimals' }]);
    }
    const litre = perLitre(bottle, input.volume_ml);
    const today = todayInTunisia();
    const market = input.market_name.replace(/\s+/g, ' ');
    await withProducerTx(producerId, (db) =>
      db.query(
        `INSERT INTO qatra.market_prices
           (product_type, market_name, price_per_litre_tnd, price_per_bottle_tnd, volume_ml, observed_on, source, reporting_producer_id)
         VALUES ($1, $2, $3, $4, $5, $6, 'producer_report', qatra.current_producer_id())
         ON CONFLICT (reporting_producer_id, product_type, market_name, volume_ml, observed_on) WHERE source = 'producer_report'
         DO UPDATE SET price_per_litre_tnd = EXCLUDED.price_per_litre_tnd, price_per_bottle_tnd = EXCLUDED.price_per_bottle_tnd`,
        [input.product_type, market, millimesToTndString(litre), millimesToTndString(bottle), input.volume_ml, today],
      ),
    );
    return { price_per_litre_millimes: litre, observed_on: today };
  },
};
