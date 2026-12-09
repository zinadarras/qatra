import { withProducerTx } from '../../db/tx.js';
import { todayInTunisia } from '../../domain/dates.js';
import { PRODUCT_TYPES } from '../../domain/productTypes.js';
import { numericToMillimes } from '../../domain/money.js';
import { workshopsService } from '../workshops/workshops.service.js';

export interface EarningsDto {
  /** current calendar month in Tunisia, e.g. "2026-12" */
  month: string;
  month_tnd: number;
  total_tnd: number;
  bottles_sold: number;
  by_product: Array<{ product_type: string; bottles: number; total_tnd: number }>;
  by_channel: Array<{ channel: string; bottles: number; total_tnd: number }>;
}

/** فلوسي: what her sales brought in. Sums are done in millimes (integers). */
export const earningsService = {
  async get(producerId: string): Promise<EarningsDto> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const r = await db.query<{ product_type: string; channel: string; price_tnd: string; month: string }>(
        `SELECT b.product_type, s.channel, s.price_tnd::text AS price_tnd,
                to_char(s.sold_at AT TIME ZONE 'Africa/Tunis', 'YYYY-MM') AS month
           FROM qatra.sales s
           JOIN qatra.bottles bo ON bo.id = s.bottle_id
           JOIN qatra.distillation_batches b ON b.id = bo.batch_id
          WHERE b.workshop_id = $1`,
        [workshopId],
      );
      const month = todayInTunisia().slice(0, 7);
      let monthM = 0;
      let totalM = 0;
      const byProduct = new Map<string, { bottles: number; m: number }>();
      const byChannel = new Map<string, { bottles: number; m: number }>();
      for (const row of r.rows) {
        const m = numericToMillimes(row.price_tnd);
        totalM += m;
        if (row.month === month) monthM += m;
        for (const [map, k] of [[byProduct, row.product_type], [byChannel, row.channel]] as const) {
          const e = map.get(k) ?? { bottles: 0, m: 0 };
          map.set(k, { bottles: e.bottles + 1, m: e.m + m });
        }
      }
      return {
        month,
        month_tnd: monthM / 1000,
        total_tnd: totalM / 1000,
        bottles_sold: r.rows.length,
        by_product: PRODUCT_TYPES.filter((p) => byProduct.has(p)).map((p) => ({
          product_type: p,
          bottles: byProduct.get(p)!.bottles,
          total_tnd: byProduct.get(p)!.m / 1000,
        })),
        by_channel: [...byChannel].map(([channel, e]) => ({ channel, bottles: e.bottles, total_tnd: e.m / 1000 })),
      };
    });
  },
};
