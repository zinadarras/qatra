import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEV_PRODUCERS, DEV_SIM_DEVICE } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { ingestionService } from '../../src/modules/ingestion/ingestion.service.js';
import { mqttService } from '../../src/modules/mqtt/mqtt.service.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;
const BOX = 'box-cool-1';
const TS = Math.floor(Date.parse('2026-04-10T09:00:00Z') / 1000);
const env = (msgId: string, extra: object) => ({ v: 1, msg_id: msgId, ts: TS, clock: 'ntp', ...extra });

async function addBox(workshopId: string, username = BOX, kind = 'still_box'): Promise<void> {
  await getPool().query(
    `INSERT INTO qatra.devices (kind, hardware_id, mqtt_username, workshop_id) VALUES ($1, $2, $2, $3)`,
    [kind, username, workshopId],
  );
}

/** A box distillation with these cooling-water readings (°C). */
async function distil(temps: number[]): Promise<void> {
  await ingestionService.ingest(BOX, env('9-1', { type: 'event', event: 'batch_start', batch_ref: '9-1', product_type: 'zhar' }), 'mqtt_live');
  for (const [i, c] of temps.entries()) {
    await ingestionService.ingest(
      BOX,
      env(`9-${i + 2}`, { type: 'measurement', batch_ref: '9-1', kind: 'cooling_water_temp', unit: 'c_centi', value: Math.round(c * 100) }),
      'mqtt_live',
    );
  }
}

describe('Cooling-water alert (per workshop, no default)', () => {
  let tokenA: string;
  const asA = () => ({ Authorization: `Bearer ${tokenA}` });
  const patch = (body: object, headers = asA()) => api().patch('/api/v1/workshops/current').set(headers).send(body);

  beforeEach(async () => {
    await resetData();
    tokenA = await login(A.code);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(closePool);

  it('has no alert until the workshop sets one', async () => {
    const ws = await api().get('/api/v1/workshops/current').set(asA());
    expect(ws.body.cooling_alert_c).toBeNull();
  });

  it('saves the threshold and sends it to her still boxes only, in 0.01 °C', async () => {
    await addBox(A.workshop.id);
    await addBox(A.workshop.id, 'orchard-1', 'orchard_sensor');
    await addBox(B.workshop.id, 'box-of-b');
    const spy = vi.spyOn(mqttService, 'publishConfig').mockImplementation(() => undefined);

    const res = await patch({ cooling_alert_c: 45.5 });
    expect(res.status).toBe(200);
    expect(res.body.cooling_alert_c).toBe(45.5);
    // her two still boxes (the seeded simulator box too), not her orchard sensor, not B's box
    expect(spy.mock.calls).toEqual([
      [BOX, { v: 1, cooling_alert_c_centi: 4550 }],
      [DEV_SIM_DEVICE.username, { v: 1, cooling_alert_c_centi: 4550 }],
    ]);

    spy.mockClear();
    const off = await patch({ cooling_alert_c: null });
    expect(off.body.cooling_alert_c).toBeNull();
    expect(spy.mock.calls.map((c) => c[1])).toEqual([
      { v: 1, cooling_alert_c_centi: null },
      { v: 1, cooling_alert_c_centi: null },
    ]);
  });

  it('refuses values that are not a plausible temperature, and any other field', async () => {
    for (const body of [{ cooling_alert_c: 0 }, { cooling_alert_c: 120 }, { cooling_alert_c: 45.3 }, { cooling_alert_c: '45' }, {}, { name: 'x' }]) {
      expect((await patch(body)).status).toBe(400);
    }
  });

  it('changes only her own workshop', async () => {
    await patch({ cooling_alert_c: 50 });
    const tokenB = await login(B.code);
    const wsB = await api().get('/api/v1/workshops/current').set('Authorization', `Bearer ${tokenB}`);
    expect(wsB.body.cooling_alert_c).toBeNull();
  });

  it('marks a batch too hot only once a threshold is set and reached', async () => {
    await addBox(A.workshop.id);
    vi.spyOn(mqttService, 'publishConfig').mockImplementation(() => undefined);
    await distil([38.2, 44.9, 47.1]);
    const list = await api().get('/api/v1/batches').set(asA());
    const detail = () => api().get(`/api/v1/batches/${list.body.items[0].id}`).set(asA());

    expect((await detail()).body.cooling).toEqual({ alert_c: null, too_hot: false });
    await patch({ cooling_alert_c: 48 });
    expect((await detail()).body.cooling).toEqual({ alert_c: 48, too_hot: false });
    await patch({ cooling_alert_c: 47 });
    expect((await detail()).body.cooling).toEqual({ alert_c: 47, too_hot: true });
  });
});
