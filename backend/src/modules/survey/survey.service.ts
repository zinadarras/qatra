import { CALIBRATION } from '../../config/calibration.js';
import type { Db } from '../../db/pool.js';
import { withSystemTx } from '../../db/tx.js';
import { numericToMillimes } from '../../domain/money.js';
import { median } from '../market/market.logic.js';
import { FORM_SOUKS, buyerInterview, producerInterview, type Submission } from './survey.parse.js';

/**
 * Field survey (§2.1) in the database: a mirror of the two KoboToolbox forms.
 * A corrected answer is updated, a deleted one deleted; an interview without
 * consent is never kept. Runs in the system context: the `research` schema is
 * closed to the producer role, and only aggregates leave it.
 */

export interface ImportResult {
  received: number;
  skipped: number; // no id or no consent
  created: number;
  updated: number;
  deleted: number;
}

async function upsertInterview(db: Db, table: string, kobo_id: number, cols: Record<string, unknown>): Promise<{ id: string; created: boolean }> {
  const names = Object.keys(cols);
  const r = await db.query<{ id: string; created: boolean }>(
    `INSERT INTO research.${table} (kobo_id, ${names.join(', ')})
     VALUES ($1, ${names.map((_, i) => `$${i + 2}`).join(', ')})
     ON CONFLICT (kobo_id) DO UPDATE SET ${names.map((n) => `${n} = EXCLUDED.${n}`).join(', ')}, imported_at = now()
     RETURNING id, (xmax = 0) AS created`,
    [kobo_id, ...Object.values(cols)],
  );
  return r.rows[0]!;
}

async function mirrorDeletes(db: Db, table: string, kept: number[]): Promise<number> {
  const r = await db.query(`DELETE FROM research.${table} WHERE NOT (kobo_id = ANY($1::bigint[]))`, [kept]);
  return r.rowCount ?? 0;
}

export const surveyService = {
  async importProducers(submissions: Submission[]): Promise<ImportResult> {
    return withSystemTx(async (db) => {
      const res: ImportResult = { received: submissions.length, skipped: 0, created: 0, updated: 0, deleted: 0 };
      const kept: number[] = [];
      for (const s of submissions) {
        const p = producerInterview(s);
        if (!p) {
          res.skipped += 1;
          continue;
        }
        kept.push(p.kobo_id);
        const { id, created } = await upsertInterview(db, 'producer_interviews', p.kobo_id, {
          submitted_at: p.submitted_at,
          interview_date: p.interview_date,
          village: p.village,
          answers: JSON.stringify(p.answers),
        });
        if (created) res.created += 1;
        else res.updated += 1;
        // The blocks are replaced as a whole: a corrected interview may have fewer rows.
        await db.query('DELETE FROM research.interview_distillations WHERE interview_id = $1', [id]);
        await db.query('DELETE FROM research.interview_sales WHERE interview_id = $1', [id]);
        await db.query('DELETE FROM research.interview_souks WHERE interview_id = $1', [id]);
        for (const d of p.distillations) {
          await db.query(
            `INSERT INTO research.interview_distillations
               (interview_id, n, product_type, month, flowers_kg, water_l, ratio_l_per_kg, duration_h, water_changes, quality)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [id, d.n, d.product_type, d.month, d.flowers_kg, d.water_l, d.ratio_l_per_kg, d.duration_h, d.water_changes, d.quality],
          );
        }
        for (const v of p.sales) {
          await db.query(
            `INSERT INTO research.interview_sales
               (interview_id, n, product_type, volume_ml, price_tnd, price_per_litre_tnd, quantity, channel, period, month)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [id, v.n, v.product_type, v.volume_ml, v.price_tnd, v.price_per_litre_tnd, v.quantity, v.channel, v.period, v.month],
          );
        }
        for (const k of p.souks) {
          await db.query(
            'INSERT INTO research.interview_souks (interview_id, souk_key, souk_name, weekday) VALUES ($1, $2, $3, $4)',
            [id, k.souk_key, k.souk_name, k.weekday],
          );
        }
      }
      res.deleted = await mirrorDeletes(db, 'producer_interviews', kept);
      return res;
    });
  },

  async importBuyers(submissions: Submission[]): Promise<ImportResult> {
    return withSystemTx(async (db) => {
      const res: ImportResult = { received: submissions.length, skipped: 0, created: 0, updated: 0, deleted: 0 };
      const kept: number[] = [];
      for (const s of submissions) {
        const b = buyerInterview(s);
        if (!b) {
          res.skipped += 1;
          continue;
        }
        kept.push(b.kobo_id);
        const { created } = await upsertInterview(db, 'buyer_interviews', b.kobo_id, {
          submitted_at: b.submitted_at,
          interview_date: b.interview_date,
          souk: b.souk,
          product_type: b.product_type,
          volume_ml: b.volume_ml,
          price_tnd: b.price_tnd,
          price_per_litre_tnd: b.price_per_litre_tnd,
          pay_more_tnd: b.pay_more_tnd,
          answers: JSON.stringify(b.answers),
        });
        if (created) res.created += 1;
        else res.updated += 1;
      }
      res.deleted = await mirrorDeletes(db, 'buyer_interviews', kept);
      return res;
    });
  },

  /**
   * §2.6: "souks cited by at least 2 surveyed producers enter the calendar".
   * One calendar row per (souk, weekday) cited by enough different interviews;
   * recomputed from scratch, so a souk no longer cited enough leaves it.
   * Rows entered by hand (no survey_key) are never touched.
   */
  async refreshCalendar(): Promise<{ souks: number; added: number; removed: number }> {
    return withSystemTx(async (db) => {
      const cited = await db.query<{ souk_key: string; weekday: number; cited_by: number; souk_name: string }>(
        `SELECT souk_key, weekday, count(DISTINCT interview_id)::int AS cited_by,
                mode() WITHIN GROUP (ORDER BY souk_name) AS souk_name
           FROM research.interview_souks
          GROUP BY souk_key, weekday
         HAVING count(DISTINCT interview_id) >= $1`,
        [CALIBRATION.surveySoukMinProducers],
      );
      const before = await db.query<{ survey_key: string; weekday: number }>(
        'SELECT survey_key, weekday FROM qatra.market_events WHERE survey_key IS NOT NULL',
      );
      const keep = new Set(cited.rows.map((c) => `${c.souk_key}|${c.weekday}`));
      let removed = 0;
      for (const e of before.rows) {
        if (keep.has(`${e.survey_key}|${e.weekday}`)) continue;
        await db.query('DELETE FROM qatra.market_events WHERE survey_key = $1 AND weekday = $2', [e.survey_key, e.weekday]);
        removed += 1;
      }
      const existing = new Set(before.rows.map((e) => `${e.survey_key}|${e.weekday}`));
      let added = 0;
      for (const c of cited.rows) {
        const known = FORM_SOUKS[c.souk_key];
        const name = known ?? { ar: `سوق ${c.souk_name}`, fr: `Souk de ${c.souk_name}`, en: `${c.souk_name} souk` };
        await db.query(
          `INSERT INTO qatra.market_events (name_ar, name_fr, name_en, kind, weekday, to_confirm, source, survey_key, cited_by)
           VALUES ($1, $2, $3, 'souk', $4, $5, 'field survey (KoboToolbox)', $6, $7)
           ON CONFLICT (survey_key, weekday) WHERE survey_key IS NOT NULL
           DO UPDATE SET name_ar = EXCLUDED.name_ar, name_fr = EXCLUDED.name_fr, name_en = EXCLUDED.name_en,
                         to_confirm = EXCLUDED.to_confirm, cited_by = EXCLUDED.cited_by`,
          [name.ar, name.fr, name.en, c.weekday, c.cited_by < CALIBRATION.surveySoukConfirmedProducers, c.souk_key, c.cited_by],
        );
        if (!existing.has(`${c.souk_key}|${c.weekday}`)) added += 1;
      }
      return { souks: cited.rows.length, added, removed };
    });
  },

  /**
   * §2.6: "other channels shown with the survey price once 3 sales support it".
   * Median price per litre of the sales described in the survey, per channel,
   * for one product; a channel with fewer sales is left out.
   */
  async channelPrices(product: string): Promise<{ channel: string; median_per_litre_millimes: number; sales: number }[]> {
    const rows = await withSystemTx(async (db) =>
      (
        await db.query<{ channel: string; per_litre: string }>(
          `SELECT channel, price_per_litre_tnd::text AS per_litre
             FROM research.interview_sales
            WHERE product_type = $1 AND channel IS NOT NULL AND price_per_litre_tnd IS NOT NULL`,
          [product],
        )
      ).rows,
    );
    const byChannel = new Map<string, number[]>();
    for (const r of rows) byChannel.set(r.channel, [...(byChannel.get(r.channel) ?? []), numericToMillimes(r.per_litre)]);
    return [...byChannel.entries()]
      .filter(([, prices]) => prices.length >= CALIBRATION.surveyChannelMinSales)
      .map(([channel, prices]) => ({ channel, median_per_litre_millimes: median(prices), sales: prices.length }))
      .sort((a, b) => b.median_per_litre_millimes - a.median_per_litre_millimes);
  },
};
