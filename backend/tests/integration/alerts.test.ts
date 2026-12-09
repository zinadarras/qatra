import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { ingestionService } from '../../src/modules/ingestion/ingestion.service.js';
import { mqttService } from '../../src/modules/mqtt/mqtt.service.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;
const BOX = 'box-alert-1';
const TS = Math.floor(Date.parse('2026-04-10T09:00:00Z') / 1000);
const env = (msgId: string, extra: object) => ({ v: 1, msg_id: msgId, ts: TS, clock: 'ntp', ...extra });

let n = 0;
async function startBatch(ref: string): Promise<void> {
  await ingestionService.ingest(BOX, env(`${ref}`, { type: 'event', event: 'batch_start', batch_ref: ref, product_type: 'zhar' }), 'mqtt_live');
}
async function reading(ref: string, c: number, channel: 'mqtt_live' | 'mqtt_backlog' = 'mqtt_live') {
  n += 1;
  return ingestionService.ingest(
    BOX,
    env(`77-${n}`, { type: 'measurement', batch_ref: ref, kind: 'cooling_water_temp', unit: 'c_centi', value: Math.round(c * 100) }),
    channel,
  );
}

describe('In-app cooling-water alerts', () => {
  let tokenA: string;
  const asA = () => ({ Authorization: `Bearer ${tokenA}` });
  const list = (headers = asA()) => api().get('/api/v1/alerts').set(headers);
  const setAlert = (c: number | null) => api().patch('/api/v1/workshops/current').set(asA()).send({ cooling_alert_c: c });

  beforeEach(async () => {
    await resetData();
    vi.spyOn(mqttService, 'publishConfig').mockImplementation(() => undefined);
    await getPool().query(
      `INSERT INTO qatra.devices (kind, hardware_id, mqtt_username, workshop_id) VALUES ('still_box', $1, $1, $2)`,
      [BOX, A.workshop.id],
    );
    tokenA = await login(A.code);
  });
  afterAll(closePool);

  it('raises nothing while she has set no alert, however hot', async () => {
    await startBatch('5-1');
    await reading('5-1', 95);
    expect((await list()).body.items).toEqual([]);
  });

  it('raises one alert per batch when a reading reaches her threshold, with the reading and the threshold', async () => {
    await setAlert(45);
    await startBatch('5-1');
    await reading('5-1', 44.99);
    expect((await list()).body.items).toEqual([]);
    await reading('5-1', 45); // reaching it counts
    await reading('5-1', 51.5); // same batch: no second alert
    const items = (await list()).body.items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'cooling_too_hot', product_type: 'zhar', value_c: 45, threshold_c: 45, seen: false });
    expect(items[0].batch_code).toMatch(/^260410-/);

    await startBatch('5-2');
    await reading('5-2', 60);
    expect((await list()).body.items).toHaveLength(2);
  });

  it('a duplicate reading does not raise again, and backlog readings count too', async () => {
    await setAlert(40);
    await startBatch('5-1');
    const first = await reading('5-1', 41, 'mqtt_backlog');
    expect(first.status).toBe('accepted');
    n -= 1; // resend the same message
    expect((await reading('5-1', 41)).status).toBe('duplicate');
    expect((await list()).body.items).toHaveLength(1);
  });

  it('she marks an alert seen; it stays listed as seen', async () => {
    await setAlert(40);
    await startBatch('5-1');
    await reading('5-1', 48);
    const [alert] = (await list()).body.items;
    const res = await api().post(`/api/v1/alerts/${alert.id}/seen`).set(asA());
    expect(res.status).toBe(204);
    expect((await list()).body.items[0]).toMatchObject({ id: alert.id, seen: true });
    // marking twice is harmless
    expect((await api().post(`/api/v1/alerts/${alert.id}/seen`).set(asA())).status).toBe(204);
  });

  it("another producer neither sees nor can dismiss her alerts", async () => {
    await setAlert(40);
    await startBatch('5-1');
    await reading('5-1', 48);
    const [alert] = (await list()).body.items;
    const tokenB = await login(B.code);
    const asB = { Authorization: `Bearer ${tokenB}` };
    expect((await list(asB)).body.items).toEqual([]);
    expect((await api().post(`/api/v1/alerts/${alert.id}/seen`).set(asB)).status).toBe(404);
    expect((await api().post('/api/v1/alerts/not-a-uuid/seen').set(asB)).status).toBe(404);
    expect((await list()).body.items[0].seen).toBe(false);
  });

  it('needs a session', async () => {
    expect((await api().get('/api/v1/alerts')).status).toBe(401);
  });
});
