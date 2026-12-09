import { env } from '../config/env.js';
import { hashAccessCode } from '../domain/accessCode.js';
import { withSystemTx } from './tx.js';

/**
 * Development seed. Refuses to run in production.
 * Producer A has a few batches; producer B has none (to see empty states).
 * Dev access codes are printed below — they are NOT secrets.
 */
export const DEV_PRODUCERS = [
  { id: '00000000-0000-4000-8000-00000000000a', name: 'Fatma', code: '12345678',
    workshop: { id: '00000000-0000-4000-8000-0000000000a1', name: 'Dar Fatma', locality: 'Dar Chaabane' } },
  { id: '00000000-0000-4000-8000-00000000000b', name: 'Mounira', code: '87654321',
    workshop: { id: '00000000-0000-4000-8000-0000000000b1', name: 'Dar Mounira', locality: 'Nabeul' } },
] as const;

export async function seed(): Promise<void> {
  if (env().NODE_ENV === 'production') throw new Error('Refusing to seed a production database');
  const pepper = env().ACCESS_CODE_PEPPER;
  await withSystemTx(async (db) => {
    for (const p of DEV_PRODUCERS) {
      await db.query(
        `INSERT INTO qatra.producers (id, display_name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
        [p.id, p.name],
      );
      await db.query(
        `INSERT INTO qatra.workshops (id, producer_id, name, public_locality) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [p.workshop.id, p.id, p.workshop.name, p.workshop.locality],
      );
      await db.query(
        `INSERT INTO qatra.access_credentials (producer_id, secret_hmac)
         SELECT $1, $2 WHERE NOT EXISTS (
           SELECT 1 FROM qatra.access_credentials WHERE producer_id = $1 AND revoked_at IS NULL)`,
        [p.id, hashAccessCode(p.code, pepper)],
      );
    }
    // The MQTT simulator's still box, installed in producer A's workshop.
    await db.query(
      `INSERT INTO qatra.devices (id, kind, hardware_id, mqtt_username, workshop_id, label)
       VALUES ($1, 'still_box', 'SIM-ESP32-0001', $2, $3, 'Simulated still box')
       ON CONFLICT (id) DO NOTHING`,
      [DEV_SIM_DEVICE.id, DEV_SIM_DEVICE.username, DEV_PRODUCERS[0].workshop.id],
    );
    // The orchard-sensor simulator, in producer A's orchard. No threshold: the
    // admin sets it from its readings (`npm run admin -- sensor threshold`).
    await db.query(
      `INSERT INTO qatra.devices (id, kind, hardware_id, mqtt_username, workshop_id, label)
       VALUES ($1, 'orchard_sensor', 'SIM-ESP32-0002', $2, $3, 'جنان الدار')
       ON CONFLICT (id) DO NOTHING`,
      [DEV_ORCHARD_SENSOR.id, DEV_ORCHARD_SENSOR.username, DEV_PRODUCERS[0].workshop.id],
    );
    await db.query('INSERT INTO qatra.orchard_sensors (device_id) VALUES ($1) ON CONFLICT (device_id) DO NOTHING', [
      DEV_ORCHARD_SENSOR.id,
    ]);
  });
}

export const DEV_SIM_DEVICE = { id: '00000000-0000-4000-8000-0000000000d1', username: 'sim-box-001' } as const;
export const DEV_ORCHARD_SENSOR = { id: '00000000-0000-4000-8000-0000000000d2', username: 'sim-orchard-001' } as const;

/**
 * Demo orchard history for producer A: three days of hourly readings, the
 * soil drying slowly after a watering, air warmer by day. Demo data only.
 */
export async function seedDemoOrchard(): Promise<void> {
  if (env().NODE_ENV === 'production') throw new Error('Refusing to seed a production database');
  await withSystemTx(async (db) => {
    const s = await db.query<{ id: string; n: number }>(
      `SELECT s.id, (SELECT count(*)::int FROM qatra.sensor_readings r WHERE r.orchard_sensor_id = s.id) AS n
         FROM qatra.orchard_sensors s WHERE s.device_id = $1`,
      [DEV_ORCHARD_SENSOR.id],
    );
    const sensor = s.rows[0];
    if (!sensor || sensor.n > 0) return;
    for (const r of demoOrchardReadings(new Date())) {
      await db.query(
        `INSERT INTO qatra.sensor_readings
           (orchard_sensor_id, workshop_id, soil_moisture_raw, air_temp_c, air_humidity_pct, measured_at, time_quality, device_msg_id)
         VALUES ($1, $2, $3, $4, $5, $6, 'device_ntp', $7)`,
        [sensor.id, DEV_PRODUCERS[0].workshop.id, r.soil, r.tempC.toFixed(2), r.humidity.toFixed(2), r.at, `demo-${r.i}`],
      );
    }
  });
}

export function demoOrchardReadings(now: Date): { i: number; at: Date; soil: number; tempC: number; humidity: number }[] {
  const hours = 72;
  return Array.from({ length: hours }, (_, i) => {
    const at = new Date(now.getTime() - (hours - i) * 3600_000);
    const hourTn = (at.getUTCHours() + 1) % 24; // Tunisia, UTC+1
    const day = Math.sin(((hourTn - 9) / 24) * 2 * Math.PI); // warmest mid-afternoon
    return {
      i,
      at,
      soil: Math.round(1450 + (i / hours) * 900 + Math.max(day, 0) * 60 + Math.sin(i * 1.3) * 15),
      tempC: Math.round((19 + 7 * day + Math.sin(i * 0.7) * 0.6) * 10) / 10,
      humidity: Math.round((60 - 18 * day + Math.sin(i * 0.9) * 2) * 10) / 10,
    };
  });
}


/**
 * Demo history for producer A only (producer B stays empty to show empty
 * states). Goes through the same batch core as the API, so ratios are
 * calculated by the real code. Not used by tests.
 */
export async function seedDemoBatches(): Promise<void> {
  if (env().NODE_ENV === 'production') throw new Error('Refusing to seed a production database');
  const { addWeight } = await import('../modules/batches/batchCore.js');
  const { batchesRepository } = await import('../modules/batches/batches.repository.js');
  const demo = [
    { code: 'DEMO-ZH1', product: 'zhar', on: '2026-03-28', flowers: 12_000, water: 13_500 },
    { code: 'DEMO-ZH2', product: 'zhar', on: '2026-04-03', flowers: 15_000, water: 16_200 },
    { code: 'DEMO-WR1', product: 'ward', on: '2026-05-12', flowers: 5_000, water: 4_100 },
  ] as const;
  const [A] = DEV_PRODUCERS;
  await withSystemTx(async (db) => {
    for (const d of demo) {
      const id = await batchesRepository.insert(db, {
        workshopId: A.workshop.id, productType: d.product, batchCode: d.code, distilledOn: d.on,
        origin: 'manual', deviceId: null, deviceBatchRef: null, clientRef: null,
      });
      if (!id) continue; // already seeded
      const manual = { source: 'manual', deviceId: null, deviceMsgId: null, measuredAt: null, timeQuality: 'user_entered' } as const;
      await addWeight(db, A.workshop.id, id, { kind: 'flower_weight', grams: d.flowers, ...manual });
      await addWeight(db, A.workshop.id, id, { kind: 'floral_water_weight', grams: d.water, ...manual });
    }
    // Cooling-water curves, so every demo batch shows one (demo data only).
    for (const d of demo) {
      const r = await db.query<{ id: string; temps: number }>(
        `SELECT b.id, (SELECT count(*)::int FROM qatra.measurements m
                        WHERE m.batch_id = b.id AND m.kind = 'cooling_water_temp') AS temps
           FROM qatra.distillation_batches b WHERE b.workshop_id = $1 AND b.batch_code = $2`,
        [A.workshop.id, d.code],
      );
      const row = r.rows[0];
      if (!row || row.temps > 0) continue;
      for (const { minute, celsius } of demoCoolingCurve(d.code)) {
        await batchesRepository.insertMeasurement(db, {
          batchId: row.id, kind: 'cooling_water_temp', value: celsius.toFixed(2), unit: 'celsius',
          source: 'manual', deviceId: null, deviceMsgId: null,
          // 08:00 in Tunisia (UTC+1) on the distillation day
          measuredAt: new Date(Date.parse(`${d.on}T07:00:00Z`) + minute * 60_000), timeQuality: 'user_entered',
        });
      }
    }
  });
}

/**
 * A believable cooling-water curve: warms up as the still heats, then levels
 * off. Deterministic per batch code; DEMO-ZH2 runs hot to show the alert.
 */
export function demoCoolingCurve(code: string): { minute: number; celsius: number }[] {
  const shape: Record<string, { start: number; top: number }> = {
    'DEMO-ZH1': { start: 22, top: 41 },
    'DEMO-ZH2': { start: 24, top: 52 },
    'DEMO-WR1': { start: 20, top: 38 },
  };
  const { start, top } = shape[code] ?? { start: 22, top: 40 };
  const seed = [...code].reduce((n, c) => n + c.charCodeAt(0), 0);
  return Array.from({ length: 13 }, (_, i) => {
    const warm = 1 - Math.exp(-i / 4);
    const wobble = Math.sin(i * 1.7 + seed) * 0.8;
    return { minute: i * 10, celsius: Math.round((start + (top - start) * warm + wobble) * 2) / 2 };
  });
}
