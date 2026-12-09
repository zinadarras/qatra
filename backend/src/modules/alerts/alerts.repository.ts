import type { Db } from '../../db/pool.js';

export type AlertKind = 'cooling_too_hot' | 'orchard_dry';

/**
 * `cooling_too_hot`: a batch's cooling water reached her alert (batch fields set).
 * `orchard_dry`: an orchard sensor recommends watering (sensor fields set).
 */
export interface AlertDto {
  id: string;
  kind: AlertKind;
  batch_id: string | null;
  batch_code: string | null;
  product_type: string | null;
  /** the reading that reached the alert, °C */
  value_c: number | null;
  /** the workshop's alert at that moment, °C */
  threshold_c: number | null;
  orchard_sensor_id: string | null;
  sensor_label: string | null;
  created_at: string;
  seen: boolean;
}

/** How long an alert stays in her list. */
export const ALERT_LIST_DAYS = 7;

export const alertsRepository = {
  /** System context (ingestion). One alert per batch and kind: later readings add nothing. */
  async raise(db: Db, a: { workshopId: string; batchId: string; kind: AlertKind; valueC: string; thresholdC: number }): Promise<boolean> {
    const r = await db.query(
      `INSERT INTO qatra.alerts (workshop_id, batch_id, kind, value_c, threshold_c)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (batch_id, kind) DO NOTHING`,
      [a.workshopId, a.batchId, a.kind, a.valueC, a.thresholdC],
    );
    return (r.rowCount ?? 0) > 0;
  },

  /** System context (ingestion). The 12-hour rule is decided before (orchardRepository.claimWateringWindow). */
  async raiseWatering(db: Db, a: { workshopId: string; sensorId: string; moistureRaw: number; threshold: number }): Promise<void> {
    await db.query(
      `INSERT INTO qatra.alerts (workshop_id, kind, orchard_sensor_id, moisture_raw, moisture_threshold)
       VALUES ($1, 'orchard_dry', $2, $3, $4)`,
      [a.workshopId, a.sensorId, a.moistureRaw, a.threshold],
    );
  },

  /** The workshop's alert threshold (system context), null when she set none. */
  async thresholdOf(db: Db, workshopId: string): Promise<number | null> {
    const r = await db.query<{ cooling_alert_c: string | null }>(
      'SELECT cooling_alert_c FROM qatra.workshops WHERE id = $1',
      [workshopId],
    );
    const v = r.rows[0]?.cooling_alert_c ?? null;
    return v === null ? null : Number(v);
  },

  /** Producer context (RLS): unseen first, then the recent seen ones. */
  async list(db: Db): Promise<AlertDto[]> {
    const r = await db.query(
      `SELECT a.id, a.kind, a.batch_id, b.batch_code, b.product_type,
              a.value_c::float8 AS value_c, a.threshold_c::float8 AS threshold_c,
              a.orchard_sensor_id, d.label AS sensor_label,
              a.created_at, a.seen_at IS NOT NULL AS seen
         FROM qatra.alerts a
         LEFT JOIN qatra.distillation_batches b ON b.id = a.batch_id
         LEFT JOIN qatra.orchard_sensors s ON s.id = a.orchard_sensor_id
         LEFT JOIN qatra.devices d ON d.id = s.device_id
        WHERE a.seen_at IS NULL OR a.created_at > now() - make_interval(days => $1)
        ORDER BY (a.seen_at IS NULL) DESC, a.created_at DESC
        LIMIT 50`,
      [ALERT_LIST_DAYS],
    );
    return r.rows;
  },

  /** Producer context (RLS): false when the alert is not hers or does not exist. */
  async markSeen(db: Db, id: string): Promise<boolean> {
    const r = await db.query(
      `UPDATE qatra.alerts SET seen_at = coalesce(seen_at, now()) WHERE id = $1 RETURNING id`,
      [id],
    );
    return (r.rowCount ?? 0) > 0;
  },
};
