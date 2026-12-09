import type { Db } from '../../db/pool.js';

export interface TotalsRow {
  batches: number;
  flowers_kg: string;
  floral_water_kg: string;
}

export interface ProductStatsRow {
  product_type: string;
  batches: number;
  floral_water_kg: string;
  avg_ratio: string | null;
}

/** Descriptive statistics only — no thresholds, no judgement (ARCHITECTURE A1). */
export const dashboardRepository = {
  async totals(db: Db, workshopId: string): Promise<TotalsRow> {
    const r = await db.query(
      `SELECT count(*)::int AS batches,
              coalesce(sum(flowers_kg), 0)::text AS flowers_kg,
              coalesce(sum(floral_water_kg), 0)::text AS floral_water_kg
         FROM qatra.batch_summary
        WHERE workshop_id = $1 AND status <> 'cancelled'`,
      [workshopId],
    );
    return r.rows[0] as TotalsRow;
  },

  /** One row per product type (all three, even with no batch), complete batches for the ratio average. */
  async byProduct(db: Db, workshopId: string): Promise<ProductStatsRow[]> {
    const r = await db.query(
      `SELECT pt.code AS product_type,
              count(s.id)::int AS batches,
              coalesce(sum(s.floral_water_kg), 0)::text AS floral_water_kg,
              round(avg(s.ratio) FILTER (WHERE s.status = 'complete'), 4)::text AS avg_ratio
         FROM qatra.product_types pt
         LEFT JOIN qatra.batch_summary s
           ON s.product_type = pt.code AND s.workshop_id = $1 AND s.status <> 'cancelled'
        GROUP BY pt.code, pt.sort_order
        ORDER BY pt.sort_order`,
      [workshopId],
    );
    return r.rows as ProductStatsRow[];
  },

  async attention(db: Db, workshopId: string): Promise<{ batches_to_decide: number; new_orders: number; souk_open: boolean }> {
    const r = await db.query(
      `SELECT
         (SELECT count(*)::int FROM qatra.distillation_batches
           WHERE workshop_id = $1 AND status = 'complete' AND sale_decision = 'undecided') AS batches_to_decide,
         (SELECT count(*)::int FROM qatra.orders WHERE workshop_id = $1 AND status = 'pending') AS new_orders,
         EXISTS (SELECT 1 FROM qatra.souk_days WHERE workshop_id = $1 AND closed_at IS NULL) AS souk_open`,
      [workshopId],
    );
    return r.rows[0];
  },
};
