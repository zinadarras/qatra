import type { Db } from '../../db/pool.js';

export interface TareRow {
  id: string;
  device_id: string;
  source: 'app' | 'box';
  status: 'sent' | 'done' | 'failed';
  requested_at: Date;
  answered_at: Date | null;
  removed_g: number | null;
  reason: string | null;
}

const COLUMNS = 'id, device_id, source, status, requested_at, answered_at, removed_g, reason';

export const tareRepository = {
  /** Producer context (RLS: her own box only). */
  async request(db: Db, a: { deviceId: string; workshopId: string }): Promise<TareRow> {
    const r = await db.query<TareRow>(
      `INSERT INTO qatra.tare_events (device_id, workshop_id, source, requested_by)
       VALUES ($1, $2, 'app', qatra.current_producer_id()) RETURNING ${COLUMNS}`,
      [a.deviceId, a.workshopId],
    );
    return r.rows[0]!;
  },

  /** A request of this box still waiting for its answer, if any (newest). */
  async pending(db: Db, deviceId: string, withinSeconds: number): Promise<TareRow | null> {
    const r = await db.query<TareRow>(
      `SELECT ${COLUMNS} FROM qatra.tare_events
        WHERE device_id = $1 AND status = 'sent' AND requested_at > now() - make_interval(secs => $2)
        ORDER BY requested_at DESC LIMIT 1`,
      [deviceId, withinSeconds],
    );
    return r.rows[0] ?? null;
  },

  async history(db: Db, deviceId: string, limit: number): Promise<TareRow[]> {
    const r = await db.query<TareRow>(
      `SELECT ${COLUMNS} FROM qatra.tare_events WHERE device_id = $1 ORDER BY requested_at DESC, id LIMIT $2`,
      [deviceId, limit],
    );
    return r.rows;
  },

  /** Latest tare of each of these boxes. */
  async latest(db: Db, deviceIds: string[]): Promise<TareRow[]> {
    if (deviceIds.length === 0) return [];
    const r = await db.query<TareRow>(
      `SELECT DISTINCT ON (device_id) ${COLUMNS} FROM qatra.tare_events
        WHERE device_id = ANY($1::uuid[]) ORDER BY device_id, requested_at DESC, id`,
      [deviceIds],
    );
    return r.rows;
  },

  // ---- system context (ingestion) ----

  async answeredBy(db: Db, deviceId: string, msgId: string): Promise<boolean> {
    const r = await db.query('SELECT 1 FROM qatra.tare_events WHERE device_id = $1 AND device_msg_id = $2', [deviceId, msgId]);
    return (r.rowCount ?? 0) > 0;
  },

  /**
   * The box's answer to a request. Only the FIRST answer counts: false when the
   * request is unknown, belongs to another box, or was already answered.
   */
  async answer(
    db: Db,
    a: { requestId: string; deviceId: string; status: 'done' | 'failed'; at: Date; removedG: number | null; reason: string | null; msgId: string },
  ): Promise<boolean> {
    const r = await db.query(
      `UPDATE qatra.tare_events
          SET status = $3, answered_at = $4, removed_g = $5, reason = $6, device_msg_id = $7
        WHERE id = $1 AND device_id = $2 AND status = 'sent'`,
      [a.requestId, a.deviceId, a.status, a.at, a.removedG, a.reason, a.msgId],
    );
    return (r.rowCount ?? 0) > 0;
  },

  /** A tare done with the box's own button: recorded in her history too. */
  async recordFromBox(
    db: Db,
    a: { deviceId: string; workshopId: string; status: 'done' | 'failed'; at: Date; removedG: number | null; reason: string | null; msgId: string },
  ): Promise<void> {
    await db.query(
      `INSERT INTO qatra.tare_events
         (device_id, workshop_id, source, status, requested_at, answered_at, removed_g, reason, device_msg_id)
       VALUES ($1, $2, 'box', $3, $4, $4, $5, $6, $7)`,
      [a.deviceId, a.workshopId, a.status, a.at, a.removedG, a.reason, a.msgId],
    );
  },
};
