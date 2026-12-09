import type { Db } from '../../db/pool.js';

export interface StockByProductRow {
  product_type: string;
  bottles_in_stock: number;
  volume_ml_in_stock: number;
}

export interface BottleRow {
  id: string;
  bottle_code: string;
  volume_ml: number;
  status: 'in_stock' | 'reserved' | 'sold' | 'withdrawn';
  batch_id: string;
  batch_code: string;
  product_type: string;
  created_at: Date;
}

/**
 * Stock = bottles, each traceable to its batch. Phase 1 is read-only: bottles
 * are not generated yet, and nothing here sells or deducts stock automatically.
 */
export const stockRepository = {
  async countInStock(db: Db, workshopId: string): Promise<number> {
    const r = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM qatra.bottles bo
         JOIN qatra.distillation_batches b ON b.id = bo.batch_id
        WHERE b.workshop_id = $1 AND bo.status = 'in_stock'`,
      [workshopId],
    );
    return r.rows[0]!.n;
  },

  async byProduct(db: Db, workshopId: string): Promise<StockByProductRow[]> {
    const r = await db.query(
      `SELECT pt.code AS product_type,
              count(bo.id)::int AS bottles_in_stock,
              coalesce(sum(bo.volume_ml), 0)::int AS volume_ml_in_stock
         FROM qatra.product_types pt
         LEFT JOIN qatra.distillation_batches b ON b.product_type = pt.code AND b.workshop_id = $1
         LEFT JOIN qatra.bottles bo ON bo.batch_id = b.id AND bo.status = 'in_stock'
        GROUP BY pt.code, pt.sort_order
        ORDER BY pt.sort_order`,
      [workshopId],
    );
    return r.rows as StockByProductRow[];
  },

  async recentBottles(db: Db, workshopId: string, limit: number): Promise<BottleRow[]> {
    const r = await db.query(
      `SELECT bo.id, bo.bottle_code, bo.volume_ml, bo.status, b.id AS batch_id, b.batch_code, b.product_type, bo.created_at
         FROM qatra.bottles bo
         JOIN qatra.distillation_batches b ON b.id = bo.batch_id
        WHERE b.workshop_id = $1
        ORDER BY bo.created_at DESC, bo.id DESC
        LIMIT $2`,
      [workshopId, limit],
    );
    return r.rows as BottleRow[];
  },
};
