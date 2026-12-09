import { deviceConfig, type DeviceConfig } from '../../domain/cooling.js';
import { orchardConfig, type OrchardConfig } from '../../domain/orchard.js';
import type { Db } from '../../db/pool.js';

export interface DeviceRow {
  id: string;
  kind: 'still_box' | 'orchard_sensor';
  mqtt_username: string;
  workshop_id: string | null;
}

/** System context only (device → workshop resolution happens before any producer is known). */
export const devicesRepository = {
  async findByMqttUsername(db: Db, username: string): Promise<DeviceRow | null> {
    const r = await db.query(
      'SELECT id, kind, mqtt_username, workshop_id FROM qatra.devices WHERE mqtt_username = $1',
      [username],
    );
    return (r.rows[0] as DeviceRow | undefined) ?? null;
  },

  /**
   * What the device reads on its retained `config` topic: a still box gets its
   * workshop's cooling alert, an orchard sensor its moisture threshold.
   * Undefined when the device is unknown or not in a workshop.
   */
  async configFor(db: Db, username: string): Promise<DeviceConfig | OrchardConfig | undefined> {
    const r = await db.query<{ kind: DeviceRow['kind']; cooling_alert_c: string | null; moisture_threshold: number | null }>(
      `SELECT d.kind, w.cooling_alert_c, s.moisture_threshold
         FROM qatra.devices d
         JOIN qatra.workshops w ON w.id = d.workshop_id
         LEFT JOIN qatra.orchard_sensors s ON s.device_id = d.id
        WHERE d.mqtt_username = $1`,
      [username],
    );
    const row = r.rows[0];
    if (!row) return undefined;
    return row.kind === 'still_box'
      ? deviceConfig(row.cooling_alert_c === null ? null : Number(row.cooling_alert_c))
      : orchardConfig(row.moisture_threshold);
  },

  async markSeen(db: Db, deviceId: string): Promise<void> {
    await db.query('UPDATE qatra.devices SET last_seen_at = now(), online = true WHERE id = $1', [deviceId]);
  },

  async setStatus(db: Db, username: string, online: boolean, firmware?: string): Promise<boolean> {
    const r = await db.query(
      `UPDATE qatra.devices
          SET online = $2,
              last_seen_at = CASE WHEN $2 THEN now() ELSE last_seen_at END,
              firmware_version = coalesce($3, firmware_version)
        WHERE mqtt_username = $1`,
      [username, online, firmware ?? null],
    );
    return (r.rowCount ?? 0) > 0;
  },

  async recordSync(
    db: Db,
    s: {
      deviceId: string | null;
      channel: 'mqtt_live' | 'mqtt_backlog' | 'ble_relay' | 'collection_point';
      received: number;
      accepted: number;
      duplicates: number;
      rejected: number;
      startedAt: Date;
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO qatra.sync_events (device_id, channel, received, accepted, duplicates, rejected, started_at, finished_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now())`,
      [s.deviceId, s.channel, s.received, s.accepted, s.duplicates, s.rejected, s.startedAt],
    );
  },
};

export interface BoxRow {
  id: string;
  mqtt_username: string;
  label: string | null;
  online: boolean;
  last_seen_at: Date | null;
  workshop_id: string;
}

/** Producer context (RLS: her own devices only). */
export const myDevicesRepository = {
  async stillBoxes(db: Db): Promise<BoxRow[]> {
    const r = await db.query<BoxRow>(
      `SELECT id, mqtt_username, label, online, last_seen_at, workshop_id FROM qatra.devices
        WHERE kind = 'still_box' AND workshop_id IS NOT NULL ORDER BY created_at, id`,
    );
    return r.rows;
  },

  async stillBox(db: Db, id: string): Promise<BoxRow | null> {
    const r = await db.query<BoxRow>(
      `SELECT id, mqtt_username, label, online, last_seen_at, workshop_id FROM qatra.devices
        WHERE id = $1 AND kind = 'still_box' AND workshop_id IS NOT NULL`,
      [id],
    );
    return r.rows[0] ?? null;
  },
};
