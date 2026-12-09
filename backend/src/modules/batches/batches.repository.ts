import type { Db } from '../../db/pool.js';
import type { ProductType, WeightKind } from '../../domain/productTypes.js';

export type MeasurementKind = WeightKind | 'cooling_water_temp';
export type MeasurementSource = 'manual' | 'device_mqtt' | 'device_ble' | 'collection_point';
export type TimeQuality = 'user_entered' | 'device_rtc' | 'device_ntp' | 'estimated' | 'server_received';

export interface BatchRow {
  id: string;
  workshop_id: string;
  product_type: ProductType | null;
  batch_code: string;
  distilled_on: string;
  status: 'open' | 'complete' | 'cancelled';
  origin: 'manual' | 'device';
  device_id: string | null;
  ratio: string | null;
  ratio_formula_version: number | null;
  flowers_kg: string | null;
  floral_water_kg: string | null;
  completed_at: Date | null;
  created_at: Date;
  sale_decision: 'undecided' | 'sell' | 'keep';
  bottles_count: number;
  /** the product's range (to-check flag); null = not set */
  ratio_min: string | null;
  ratio_max: string | null;
  /** her OTHER complete batches of the same product: count, mean ratio, sample SD */
  hist_n: number;
  hist_mean: string | null;
  hist_sd: string | null;
}

export interface MeasurementRow {
  id: string;
  kind: MeasurementKind;
  value: string;
  unit: 'kg' | 'celsius';
  source: MeasurementSource;
  measured_at: Date | null;
  time_quality: TimeQuality;
  is_current: boolean;
  created_at: Date;
}

export interface NewBatch {
  workshopId: string;
  productType: ProductType | null;
  batchCode: string;
  distilledOn: string;
  origin: 'manual' | 'device';
  deviceId: string | null;
  deviceBatchRef: string | null;
  clientRef: string | null;
}

export interface NewMeasurement {
  batchId: string;
  kind: MeasurementKind;
  value: string; // NUMERIC as a decimal string, never a float
  unit: 'kg' | 'celsius';
  source: MeasurementSource;
  deviceId: string | null;
  deviceMsgId: string | null;
  measuredAt: Date | null;
  timeQuality: TimeQuality;
}

const SUMMARY_COLUMNS = `id, workshop_id, product_type, batch_code, distilled_on, status, origin, device_id,
  ratio, ratio_formula_version, flowers_kg, floral_water_kg, completed_at, created_at, sale_decision,
  (SELECT count(*) FROM qatra.bottles bo WHERE bo.batch_id = batch_summary.id)::int AS bottles_count,
  (SELECT pt.ratio_min::text FROM qatra.product_types pt WHERE pt.code = batch_summary.product_type) AS ratio_min,
  (SELECT pt.ratio_max::text FROM qatra.product_types pt WHERE pt.code = batch_summary.product_type) AS ratio_max,
  h.hist_n, h.hist_mean, h.hist_sd`;
/** Her own history for the to-check flag (§2.6): her other complete batches of the same product. */
const HISTORY_JOIN = `LEFT JOIN LATERAL (
    SELECT count(*)::int AS hist_n, avg(o.ratio)::text AS hist_mean, stddev_samp(o.ratio)::text AS hist_sd
      FROM qatra.distillation_batches o
     WHERE o.workshop_id = batch_summary.workshop_id AND o.product_type = batch_summary.product_type
       AND o.status = 'complete' AND o.ratio IS NOT NULL AND o.id <> batch_summary.id
  ) h ON true`;

/**
 * Used both inside withProducerTx (RLS limits rows to the caller) and inside
 * withSystemTx for device ingestion. Every query is also filtered by the
 * workshop explicitly — RLS is the second wall, not the only one.
 */
export const batchesRepository = {
  /** Returns the new id, or null if a unique constraint (client_ref, device ref, batch code) hit. */
  async insert(db: Db, b: NewBatch): Promise<string | null> {
    const r = await db.query<{ id: string }>(
      `INSERT INTO qatra.distillation_batches
         (workshop_id, product_type, batch_code, distilled_on, origin, device_id, device_batch_ref, client_ref)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [b.workshopId, b.productType, b.batchCode, b.distilledOn, b.origin, b.deviceId, b.deviceBatchRef, b.clientRef],
    );
    return r.rows[0]?.id ?? null;
  },

  async findIdByClientRef(db: Db, workshopId: string, clientRef: string): Promise<string | null> {
    const r = await db.query<{ id: string }>(
      'SELECT id FROM qatra.distillation_batches WHERE workshop_id = $1 AND client_ref = $2',
      [workshopId, clientRef],
    );
    return r.rows[0]?.id ?? null;
  },

  async findIdByDeviceRef(db: Db, deviceId: string, deviceBatchRef: string): Promise<{ id: string; workshopId: string } | null> {
    const r = await db.query<{ id: string; workshop_id: string }>(
      'SELECT id, workshop_id FROM qatra.distillation_batches WHERE device_id = $1 AND device_batch_ref = $2',
      [deviceId, deviceBatchRef],
    );
    const row = r.rows[0];
    return row ? { id: row.id, workshopId: row.workshop_id } : null;
  },

  /** Row lock: serialises concurrent measurement writes on the same batch. */
  async lock(db: Db, workshopId: string, batchId: string): Promise<boolean> {
    const r = await db.query(
      'SELECT 1 FROM qatra.distillation_batches WHERE id = $1 AND workshop_id = $2 FOR UPDATE',
      [batchId, workshopId],
    );
    return (r.rowCount ?? 0) > 0;
  },

  async findSummary(db: Db, workshopId: string, batchId: string): Promise<BatchRow | null> {
    const r = await db.query(
      `SELECT ${SUMMARY_COLUMNS} FROM qatra.batch_summary ${HISTORY_JOIN} WHERE id = $1 AND workshop_id = $2`,
      [batchId, workshopId],
    );
    return (r.rows[0] as BatchRow | undefined) ?? null;
  },

  async list(
    db: Db,
    workshopId: string,
    /** `afterId`: id of the last batch of the previous page (keyset pagination). */
    opts: { limit: number; productType?: ProductType | undefined; afterId?: string | undefined },
  ): Promise<BatchRow[]> {
    const params: unknown[] = [workshopId];
    let where = 'workshop_id = $1';
    if (opts.productType) {
      params.push(opts.productType);
      where += ` AND product_type = $${params.length}`;
    }
    if (opts.afterId) {
      // Compare against the exact DB values (microsecond timestamps survive).
      params.push(opts.afterId);
      where += ` AND (distilled_on, created_at, id) < (
        SELECT c.distilled_on, c.created_at, c.id FROM qatra.distillation_batches c
         WHERE c.id = $${params.length} AND c.workshop_id = $1)`;
    }
    params.push(opts.limit);
    const r = await db.query(
      `SELECT ${SUMMARY_COLUMNS} FROM qatra.batch_summary ${HISTORY_JOIN} WHERE ${where}
        ORDER BY distilled_on DESC, created_at DESC, id DESC LIMIT $${params.length}`,
      params,
    );
    return r.rows as BatchRow[];
  },

  async listMeasurements(db: Db, batchId: string): Promise<MeasurementRow[]> {
    const r = await db.query(
      `SELECT id, kind, value, unit, source, measured_at, time_quality, is_current, created_at
         FROM qatra.measurements WHERE batch_id = $1 ORDER BY created_at, id`,
      [batchId],
    );
    return r.rows as MeasurementRow[];
  },

  async hasBottles(db: Db, batchId: string): Promise<boolean> {
    const r = await db.query('SELECT 1 FROM qatra.bottles WHERE batch_id = $1 LIMIT 1', [batchId]);
    return (r.rowCount ?? 0) > 0;
  },

  /**
   * Insert a measurement. For weights, the previous current value of the same
   * kind is superseded (kept for audit, `is_current = false`).
   * Device messages already seen (same device_id + device_msg_id) are ignored.
   */
  async insertMeasurement(db: Db, m: NewMeasurement): Promise<'inserted' | 'duplicate'> {
    if (m.deviceId && m.deviceMsgId) {
      const seen = await db.query('SELECT 1 FROM qatra.measurements WHERE device_id = $1 AND device_msg_id = $2', [
        m.deviceId,
        m.deviceMsgId,
      ]);
      if ((seen.rowCount ?? 0) > 0) return 'duplicate';
    }
    if (m.kind !== 'cooling_water_temp') {
      await db.query(
        'UPDATE qatra.measurements SET is_current = false WHERE batch_id = $1 AND kind = $2 AND is_current',
        [m.batchId, m.kind],
      );
    }
    await db.query(
      `INSERT INTO qatra.measurements
         (batch_id, kind, value, unit, source, device_id, device_msg_id, measured_at, time_quality)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [m.batchId, m.kind, m.value, m.unit, m.source, m.deviceId, m.deviceMsgId, m.measuredAt, m.timeQuality],
    );
    return 'inserted';
  },

  async setProductType(db: Db, batchId: string, productType: ProductType): Promise<void> {
    await db.query('UPDATE qatra.distillation_batches SET product_type = $2 WHERE id = $1', [batchId, productType]);
  },

  /** Store the calculated ratio; the batch is complete when the ratio and product are known. */
  async setRatio(db: Db, batchId: string, ratio: { value: string; formulaVersion: number } | null): Promise<void> {
    await db.query(
      `UPDATE qatra.distillation_batches
          SET ratio = $2::numeric,
              ratio_formula_version = $3::smallint,
              status = CASE
                WHEN status = 'cancelled' THEN status
                WHEN $2::numeric IS NOT NULL AND product_type IS NOT NULL THEN 'complete'
                ELSE 'open' END,
              completed_at = CASE
                WHEN $2::numeric IS NOT NULL AND product_type IS NOT NULL THEN coalesce(completed_at, now())
                ELSE NULL END
        WHERE id = $1`,
      [batchId, ratio?.value ?? null, ratio?.formulaVersion ?? null],
    );
  },
};
