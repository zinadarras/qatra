import type { Db } from '../../db/pool.js';

export interface SensorRow {
  id: string;
  device_id: string;
  label: string | null;
  last_seen_at: Date | null;
  moisture_threshold: number | null;
  last_alert_at: Date | null;
  soil_raw: number | null;
  soil_at: Date | null;
  air_temp_c: number | null;
  air_humidity_pct: number | null;
  air_at: Date | null;
}

export interface ReadingRow {
  at: Date;
  soil_moisture_raw: number | null;
  air_temp_c: number | null;
  air_humidity_pct: number | null;
}

/** How far back her orchard curve goes. */
export const READINGS_DAYS = 7;

const SENSOR_COLUMNS = `
  s.id, d.id AS device_id, d.label, d.last_seen_at, s.moisture_threshold, s.last_alert_at,
  soil.soil_moisture_raw AS soil_raw, soil.at AS soil_at,
  air.air_temp_c::float8 AS air_temp_c, air.air_humidity_pct::float8 AS air_humidity_pct, air.at AS air_at
  FROM qatra.orchard_sensors s
  JOIN qatra.devices d ON d.id = s.device_id
  LEFT JOIN LATERAL (
    SELECT r.soil_moisture_raw, coalesce(r.measured_at, r.created_at) AS at FROM qatra.sensor_readings r
     WHERE r.orchard_sensor_id = s.id AND r.workshop_id = d.workshop_id AND r.soil_moisture_raw IS NOT NULL
     ORDER BY coalesce(r.measured_at, r.created_at) DESC, r.created_at DESC LIMIT 1) soil ON true
  LEFT JOIN LATERAL (
    SELECT r.air_temp_c, r.air_humidity_pct, coalesce(r.measured_at, r.created_at) AS at FROM qatra.sensor_readings r
     WHERE r.orchard_sensor_id = s.id AND r.workshop_id = d.workshop_id
       AND (r.air_temp_c IS NOT NULL OR r.air_humidity_pct IS NOT NULL)
     ORDER BY coalesce(r.measured_at, r.created_at) DESC, r.created_at DESC LIMIT 1) air ON true
 WHERE d.kind = 'orchard_sensor' AND d.workshop_id IS NOT NULL`;

/** Producer context (RLS): her sensors and their readings only. */
export const myOrchardRepository = {
  async sensors(db: Db): Promise<SensorRow[]> {
    return (await db.query<SensorRow>(`SELECT ${SENSOR_COLUMNS} ORDER BY d.created_at, d.id`)).rows;
  },

  async sensor(db: Db, id: string): Promise<SensorRow | null> {
    return (await db.query<SensorRow>(`SELECT ${SENSOR_COLUMNS} AND s.id = $1`, [id])).rows[0] ?? null;
  },

  /** Readings taken while the sensor was in her workshop, oldest first. */
  async readings(db: Db, sensorId: string): Promise<ReadingRow[]> {
    const r = await db.query<ReadingRow>(
      `SELECT coalesce(measured_at, created_at) AS at, soil_moisture_raw,
              air_temp_c::float8 AS air_temp_c, air_humidity_pct::float8 AS air_humidity_pct
         FROM qatra.sensor_readings
        WHERE orchard_sensor_id = $1 AND coalesce(measured_at, created_at) > now() - make_interval(days => $2)
        ORDER BY coalesce(measured_at, created_at), created_at, id
        LIMIT 2000`,
      [sensorId, READINGS_DAYS],
    );
    return r.rows;
  },
};

/** System context (ingestion, admin). */
export const orchardRepository = {
  /** The device's sensor settings, created on first sight (no threshold). */
  async sensorOf(db: Db, deviceId: string): Promise<{ id: string; moisture_threshold: number | null }> {
    await db.query('INSERT INTO qatra.orchard_sensors (device_id) VALUES ($1) ON CONFLICT (device_id) DO NOTHING', [deviceId]);
    const r = await db.query<{ id: string; moisture_threshold: number | null }>(
      'SELECT id, moisture_threshold FROM qatra.orchard_sensors WHERE device_id = $1',
      [deviceId],
    );
    return r.rows[0]!;
  },

  /** False when this message was already stored (the sensor resent it). */
  async insertReading(
    db: Db,
    r: {
      sensorId: string;
      workshopId: string;
      soilRaw: number | null;
      airTempC: string | null;
      airHumidityPct: string | null;
      measuredAt: Date | null;
      timeQuality: 'device_rtc' | 'device_ntp' | 'server_received';
      msgId: string;
    },
  ): Promise<boolean> {
    const res = await db.query(
      `INSERT INTO qatra.sensor_readings
         (orchard_sensor_id, workshop_id, soil_moisture_raw, air_temp_c, air_humidity_pct, measured_at, time_quality, device_msg_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (orchard_sensor_id, device_msg_id) DO NOTHING`,
      [r.sensorId, r.workshopId, r.soilRaw, r.airTempC, r.airHumidityPct, r.measuredAt, r.timeQuality, r.msgId],
    );
    return (res.rowCount ?? 0) > 0;
  },

  /**
   * Takes the sensor's 12-hour window: true at most once every 12 hours, even
   * when two readings arrive at the same moment (one UPDATE decides).
   */
  async claimWateringWindow(db: Db, sensorId: string, hours: number): Promise<boolean> {
    const r = await db.query(
      `UPDATE qatra.orchard_sensors SET last_alert_at = now()
        WHERE id = $1 AND (last_alert_at IS NULL OR last_alert_at <= now() - make_interval(hours => $2))`,
      [sensorId, hours],
    );
    return (r.rowCount ?? 0) > 0;
  },
};
