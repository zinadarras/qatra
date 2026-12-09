import type { Db } from '../../db/pool.js';
import { withProducerTx } from '../../db/tx.js';
import { WATERING_INTERVAL_HOURS, isRecent, needsWater } from '../../domain/orchard.js';
import { Errors } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { alertsRepository as alerts } from '../alerts/alerts.repository.js';
import { myOrchardRepository as mine, orchardRepository as repo, type ReadingRow, type SensorRow } from './orchard.repository.js';

export interface OrchardSensorDto {
  id: string;
  label: string | null;
  /** The sensor sleeps between readings: when it last spoke, not "online". */
  last_seen_at: string | null;
  /** Raw scale; null until the admin sets it at installation (no default). */
  moisture_threshold: number | null;
  /** The last soil reading is above the threshold (raw rises as the soil dries). Null: cannot tell. */
  needs_water: boolean | null;
  soil: { raw: number; at: string } | null;
  air: { temp_c: number | null; humidity_pct: number | null; at: string } | null;
  last_recommended_at: string | null;
}

export interface ReadingDto {
  at: string;
  soil_moisture_raw: number | null;
  air_temp_c: number | null;
  air_humidity_pct: number | null;
}

const sensorDto = (s: SensorRow): OrchardSensorDto => ({
  id: s.id,
  label: s.label,
  last_seen_at: s.last_seen_at?.toISOString() ?? null,
  moisture_threshold: s.moisture_threshold,
  needs_water: s.moisture_threshold === null || s.soil_raw === null ? null : needsWater(s.soil_raw, s.moisture_threshold),
  soil: s.soil_raw === null ? null : { raw: s.soil_raw, at: s.soil_at!.toISOString() },
  air: s.air_at === null ? null : { temp_c: s.air_temp_c, humidity_pct: s.air_humidity_pct, at: s.air_at.toISOString() },
  last_recommended_at: s.last_alert_at?.toISOString() ?? null,
});

const readingDto = (r: ReadingRow): ReadingDto => ({
  at: r.at.toISOString(),
  soil_moisture_raw: r.soil_moisture_raw,
  air_temp_c: r.air_temp_c,
  air_humidity_pct: r.air_humidity_pct,
});

export interface SensorReading {
  msgId: string;
  soilRaw: number | null;
  airTempC: string | null;
  airHumidityPct: string | null;
  measuredAt: Date | null;
  timeQuality: 'device_rtc' | 'device_ntp' | 'server_received';
}

export const orchardService = {
  /**
   * Ingestion (system context, same transaction). Stores the reading; when its
   * soil moisture is below the sensor's threshold and the last recommendation
   * is more than 12 hours old, recommends watering (an alert on her phone).
   */
  async ingestReading(db: Db, device: { id: string; workshop_id: string }, r: SensorReading): Promise<'accepted' | 'duplicate'> {
    const sensor = await repo.sensorOf(db, device.id);
    const stored = await repo.insertReading(db, { ...r, sensorId: sensor.id, workshopId: device.workshop_id });
    if (!stored) return 'duplicate';
    if (
      needsWater(r.soilRaw, sensor.moisture_threshold) &&
      isRecent(r.measuredAt) &&
      (await repo.claimWateringWindow(db, sensor.id, WATERING_INTERVAL_HOURS))
    ) {
      await alerts.raiseWatering(db, {
        workshopId: device.workshop_id,
        sensorId: sensor.id,
        moistureRaw: r.soilRaw!,
        threshold: sensor.moisture_threshold!,
      });
      logger.info({ sensorId: sensor.id, soilRaw: r.soilRaw, threshold: sensor.moisture_threshold }, 'watering recommended');
    }
    return 'accepted';
  },

  async list(producerId: string): Promise<OrchardSensorDto[]> {
    return withProducerTx(producerId, async (db) => (await mine.sensors(db)).map(sensorDto));
  },

  async readings(producerId: string, sensorId: string): Promise<ReadingDto[]> {
    return withProducerTx(producerId, async (db) => {
      if (!(await mine.sensor(db, sensorId))) throw Errors.notFound('Sensor');
      return (await mine.readings(db, sensorId)).map(readingDto);
    });
  },
};
