import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEV_ORCHARD_SENSOR, DEV_PRODUCERS, DEV_SIM_DEVICE } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { withSystemTx } from '../../src/db/tx.js';
import { adminService as admin } from '../../src/modules/admin/admin.service.js';
import { devicesRepository } from '../../src/modules/devices/devices.repository.js';
import { ingestionService } from '../../src/modules/ingestion/ingestion.service.js';
import { mqttService } from '../../src/modules/mqtt/mqtt.service.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;
const SENSOR = DEV_ORCHARD_SENSOR.username;
const now = () => Math.floor(Date.now() / 1000);

let n = 0;
async function reading(extra: object, opts: { ts?: number | null; device?: string } = {}) {
  n += 1;
  const ts = opts.ts === undefined ? now() : opts.ts;
  return ingestionService.ingest(
    opts.device ?? SENSOR,
    { v: 1, msg_id: `5-${n}`, ts, clock: ts === null ? 'none' : 'ntp', type: 'reading', ...extra },
    'mqtt_live',
  );
}
const setThreshold = (v: number | null) => admin.setSensorThreshold(SENSOR, v);
const rewindWindow = (hours: number) =>
  getPool().query(
    `UPDATE qatra.orchard_sensors SET last_alert_at = last_alert_at - make_interval(hours => $1) WHERE device_id = $2`,
    [hours, DEV_ORCHARD_SENSOR.id],
  );

describe('Orchard sensor: watering recommendation (§2.6)', () => {
  let tokenA: string;
  let tokenB: string;
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const alerts = (t = tokenA) => api().get('/api/v1/alerts').set(as(t));
  const orchard = (t = tokenA) => api().get('/api/v1/orchard').set(as(t));

  beforeEach(async () => {
    await resetData();
    vi.spyOn(mqttService, 'publishConfig').mockImplementation(() => undefined);
    tokenA = await login(A.code);
    tokenB = await login(B.code);
  });
  afterAll(closePool);

  it('stores readings, converting from the wire (0.01 °C, 0.01 %)', async () => {
    const r = await reading({ soil_moisture_raw: 2400, air_temp_c_centi: 2155, air_humidity_pct_centi: 6120 });
    expect(r).toMatchObject({ status: 'accepted', ack: true });
    const list = (await orchard()).body.items;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      label: 'جنان الدار',
      moisture_threshold: null,
      needs_water: null, // no threshold: cannot tell
      soil: { raw: 2400 },
      air: { temp_c: 21.55, humidity_pct: 61.2 },
      last_recommended_at: null,
    });
  });

  it('recommends nothing while the sensor has no threshold, however dry', async () => {
    await reading({ soil_moisture_raw: 4000 });
    expect((await alerts()).body.items).toEqual([]);
  });

  it('recommends watering once when the soil is drier than the threshold, then not again for 12 hours', async () => {
    await setThreshold(2600);
    await reading({ soil_moisture_raw: 2600 }); // at the threshold: not yet
    expect((await alerts()).body.items).toEqual([]);

    await reading({ soil_moisture_raw: 2750 });
    let items = (await alerts()).body.items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'orchard_dry', sensor_label: 'جنان الدار', batch_id: null, seen: false });
    expect((await orchard()).body.items[0]).toMatchObject({ needs_water: true, soil: { raw: 2750 } });

    await reading({ soil_moisture_raw: 2900 }); // still dry, same 12 hours
    await rewindWindow(11);
    await reading({ soil_moisture_raw: 2950 });
    expect((await alerts()).body.items).toHaveLength(1);

    await rewindWindow(2); // now 13 hours ago
    await reading({ soil_moisture_raw: 2950 });
    items = (await alerts()).body.items;
    expect(items).toHaveLength(2);
  });

  it('a moist reading recommends nothing, and does not use up the 12 hours', async () => {
    await setThreshold(2600);
    await reading({ soil_moisture_raw: 1800 });
    expect((await orchard()).body.items[0]).toMatchObject({ needs_water: false, last_recommended_at: null });
    await reading({ soil_moisture_raw: 2700 });
    expect((await alerts()).body.items).toHaveLength(1);
  });

  it('an old reading from the sensor memory is kept but recommends nothing now', async () => {
    await setThreshold(2600);
    await reading({ soil_moisture_raw: 3000 }, { ts: now() - 13 * 3600 });
    expect((await alerts()).body.items).toEqual([]);
    expect((await api().get(`/api/v1/orchard/${(await orchard()).body.items[0].id}/readings`).set(as(tokenA))).body.items).toHaveLength(1);
  });

  it('a resent reading is a duplicate and recommends nothing more', async () => {
    await setThreshold(2600);
    await reading({ soil_moisture_raw: 2800 });
    await rewindWindow(13);
    n -= 1;
    expect((await reading({ soil_moisture_raw: 2800 })).status).toBe('duplicate');
    expect((await alerts()).body.items).toHaveLength(1);
  });

  it('refuses readings from a still box and box messages from a sensor, freeing their memory', async () => {
    expect(await reading({ soil_moisture_raw: 2000 }, { device: DEV_SIM_DEVICE.username })).toMatchObject({
      status: 'rejected',
      reason: 'unsupported_for_device_kind',
      ack: true,
    });
    const r = await ingestionService.ingest(
      SENSOR,
      { v: 1, msg_id: '9-9', ts: now(), clock: 'ntp', type: 'measurement', batch_ref: 'x', kind: 'cooling_water_temp', unit: 'c_centi', value: 4000 },
      'mqtt_live',
    );
    expect(r).toMatchObject({ status: 'rejected', reason: 'unsupported_for_device_kind', ack: true });
  });

  it('keeps readings of an unassigned sensor on the sensor (no ack)', async () => {
    await admin.assignDevice(SENSOR, null);
    expect(await reading({ soil_moisture_raw: 2000 })).toMatchObject({ status: 'rejected', reason: 'device_unassigned', ack: false });
  });

  it('readings curve: oldest first, hers only, and 404 for another producer', async () => {
    await reading({ soil_moisture_raw: 1500 }, { ts: now() - 7200 });
    await reading({ soil_moisture_raw: 1600, air_temp_c_centi: 2000 }, { ts: now() - 3600 });
    const id = (await orchard()).body.items[0].id;
    const res = await api().get(`/api/v1/orchard/${id}/readings`).set(as(tokenA));
    expect(res.body.items.map((r: { soil_moisture_raw: number }) => r.soil_moisture_raw)).toEqual([1500, 1600]);
    expect((await orchard(tokenB)).body.items).toEqual([]);
    expect((await api().get(`/api/v1/orchard/${id}/readings`).set(as(tokenB))).status).toBe(404);
    expect((await api().get('/api/v1/orchard/not-a-uuid/readings').set(as(tokenA))).status).toBe(404);
  });

  it('a sensor moved to another producer: she never sees the old history, and the threshold is gone', async () => {
    await setThreshold(2600);
    await reading({ soil_moisture_raw: 2800 }); // A's history and A's recommendation
    const moved = await admin.assignDevice(SENSOR, B.name);
    expect(moved.thresholdReset).toBe(true);

    const bList = (await orchard(tokenB)).body.items;
    expect(bList).toHaveLength(1);
    expect(bList[0]).toMatchObject({ moisture_threshold: null, soil: null, last_recommended_at: null });
    expect((await api().get(`/api/v1/orchard/${bList[0].id}/readings`).set(as(tokenB))).body.items).toEqual([]);
    expect((await alerts(tokenB)).body.items).toEqual([]);

    await reading({ soil_moisture_raw: 3000 }); // B's soil, no threshold yet
    expect((await alerts(tokenB)).body.items).toEqual([]);
    expect((await orchard()).body.items).toEqual([]); // A no longer has the sensor
    const { rows } = await getPool().query('SELECT workshop_id FROM qatra.sensor_readings ORDER BY created_at');
    expect(rows.map((r) => r.workshop_id)).toEqual([A.workshop.id, B.workshop.id]);
  });

  it('the sensor reads its threshold on its retained config', async () => {
    expect(await withSystemTx((db) => devicesRepository.configFor(db, SENSOR))).toEqual({ v: 1, moisture_threshold_raw: null });
    await setThreshold(2550);
    expect(await withSystemTx((db) => devicesRepository.configFor(db, SENSOR))).toEqual({ v: 1, moisture_threshold_raw: 2550 });
    expect(await withSystemTx((db) => devicesRepository.configFor(db, DEV_SIM_DEVICE.username))).toEqual({
      v: 1,
      cooling_alert_c_centi: null,
    });
  });

  it('admin: registers a sensor without threshold; refuses impossible thresholds and non-sensors', async () => {
    const r = await admin.addDevice({ hardwareId: 'ESP-ORCH-9', kind: 'orchard_sensor', producer: A.name });
    expect(r.mqttUsername).toMatch(/^sensor-[0-9a-z]{6}$/);
    const s = await getPool().query('SELECT moisture_threshold FROM qatra.orchard_sensors WHERE device_id = $1', [r.id]);
    expect(s.rows).toEqual([{ moisture_threshold: null }]);
    for (const bad of [-1, 4096, 2500.5]) await expect(admin.setSensorThreshold(r.id, bad)).rejects.toThrow(/0 to 4095/);
    await expect(admin.setSensorThreshold(DEV_SIM_DEVICE.username, 2000)).rejects.toThrow(/not an orchard sensor/);
    expect((await orchard()).body.items).toHaveLength(2);
  });
});
