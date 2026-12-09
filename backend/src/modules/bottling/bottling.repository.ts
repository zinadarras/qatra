import type { Db } from '../../db/pool.js';

export interface BottleRow {
  id: string;
  bottle_code: string;
  volume_ml: number;
  status: 'in_stock' | 'at_souk' | 'reserved' | 'sold' | 'withdrawn';
  public_token: string;
  scans: number;
  created_at: Date;
}

export const bottlingRepository = {
  async setDecision(db: Db, batchId: string, decision: 'sell' | 'keep'): Promise<void> {
    await db.query('UPDATE qatra.distillation_batches SET sale_decision = $2, decided_at = now() WHERE id = $1', [
      batchId,
      decision,
    ]);
  },

  /** Bottles of this batch that are no longer at home (at a souk, reserved, sold, withdrawn). */
  async countOutOfStock(db: Db, batchId: string): Promise<number> {
    const r = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM qatra.bottles WHERE batch_id = $1 AND status <> 'in_stock'",
      [batchId],
    );
    return r.rows[0]!.n;
  },

  async bottledMl(db: Db, batchId: string): Promise<number> {
    const r = await db.query<{ ml: number }>(
      'SELECT coalesce(sum(volume_ml), 0)::int AS ml FROM qatra.bottles WHERE batch_id = $1',
      [batchId],
    );
    return r.rows[0]!.ml;
  },

  /** Returns the new id, or null if the printed code already exists. */
  async insertBottle(db: Db, batchId: string, code: string, volumeMl: number): Promise<string | null> {
    const r = await db.query<{ id: string }>(
      `INSERT INTO qatra.bottles (batch_id, bottle_code, volume_ml) VALUES ($1, $2, $3)
       ON CONFLICT (bottle_code) DO NOTHING RETURNING id`,
      [batchId, code, volumeMl],
    );
    return r.rows[0]?.id ?? null;
  },

  async insertQr(db: Db, bottleId: string, token: string): Promise<void> {
    await db.query('INSERT INTO qatra.qr_codes (bottle_id, public_token) VALUES ($1, $2)', [bottleId, token]);
  },

  async insertMovement(
    db: Db,
    bottleId: string,
    movement: 'bottled' | 'taken_to_souk' | 'returned' | 'reserved' | 'released' | 'sold' | 'withdrawn',
    refs: { saleId?: string; orderId?: string; note?: string } = {},
  ): Promise<void> {
    await db.query(
      'INSERT INTO qatra.stock_movements (bottle_id, movement, sale_id, order_id, note) VALUES ($1, $2, $3, $4, $5)',
      [bottleId, movement, refs.saleId ?? null, refs.orderId ?? null, refs.note ?? null],
    );
  },

  async listForBatch(db: Db, batchId: string): Promise<BottleRow[]> {
    const r = await db.query(
      `SELECT bo.id, bo.bottle_code, bo.volume_ml, bo.status, q.public_token, q.scans, bo.created_at
         FROM qatra.bottles bo JOIN qatra.qr_codes q ON q.bottle_id = bo.id
        WHERE bo.batch_id = $1
        ORDER BY bo.created_at, bo.bottle_code`,
      [batchId],
    );
    return r.rows as BottleRow[];
  },
};
