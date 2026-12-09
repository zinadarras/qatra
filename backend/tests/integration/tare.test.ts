import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEV_PRODUCERS, DEV_SIM_DEVICE } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { ingestionService } from '../../src/modules/ingestion/ingestion.service.js';
import { mqttService } from '../../src/modules/mqtt/mqtt.service.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;
const BOX = DEV_SIM_DEVICE.username;
const TS = Math.floor(Date.parse('2026-12-07T09:00:00Z') / 1000);
let seq = 0;
const answer = (extra: object) => ({ v: 1, msg_id: `5-${++seq}`, ts: TS, clock: 'ntp', type: 'tare_result', ...extra });

describe('Remote tare, with history', () => {
  let tokenA: string;
  const asA = () => ({ Authorization: `Bearer ${tokenA}` });
  const tare = (headers = asA(), id: string = DEV_SIM_DEVICE.id) => api().post(`/api/v1/devices/${id}/tare`).set(headers);
  const history = (headers = asA(), id: string = DEV_SIM_DEVICE.id) => api().get(`/api/v1/devices/${id}/tares`).set(headers);
  let sent: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    await resetData();
    await getPool().query('UPDATE qatra.devices SET online = true WHERE id = $1', [DEV_SIM_DEVICE.id]);
    sent = vi.spyOn(mqttService, 'sendCommand').mockImplementation(() => undefined);
    tokenA = await login(A.code);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(closePool);

  it('lists her still boxes with their connection and last tare', async () => {
    const res = await api().get('/api/v1/devices').set(asA());
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([
      expect.objectContaining({ id: DEV_SIM_DEVICE.id, online: true, last_tare: null }),
    ]);
  });

  it('records the request, sends the tare command to that box, and the box answer completes it', async () => {
    const res = await tare();
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ source: 'app', status: 'sent', answered_at: null });
    expect(sent).toHaveBeenCalledWith(BOX, { v: 1, type: 'tare', request_id: res.body.id });

    const r = await ingestionService.ingest(BOX, answer({ request_id: res.body.id, status: 'done', removed_g: 840 }), 'mqtt_live');
    expect(r).toMatchObject({ status: 'accepted', ack: true });

    const [t] = (await history()).body.items;
    expect(t).toMatchObject({ id: res.body.id, source: 'app', status: 'done', removed_g: 840, reason: null });
    expect(t.answered_at).toBe('2026-12-07T09:00:00.000Z');
    const box = (await api().get('/api/v1/devices').set(asA())).body.items[0];
    expect(box.last_tare.id).toBe(res.body.id);
  });

  it('keeps every tare in the history, newest first, including the box button and failures', async () => {
    const first = (await tare()).body;
    await ingestionService.ingest(BOX, answer({ request_id: first.id, status: 'failed', reason: 'unstable' }), 'mqtt_live');
    const second = (await tare()).body;
    await ingestionService.ingest(BOX, answer({ request_id: second.id, status: 'done', removed_g: 1200 }), 'mqtt_live');
    await ingestionService.ingest(BOX, answer({ status: 'done', removed_g: 0, ts: TS + 60 }), 'mqtt_live'); // box button

    const items = (await history()).body.items;
    expect(items).toHaveLength(3);
    expect(items.map((t: { source: string }) => t.source).sort()).toEqual(['app', 'app', 'box']);
    expect(items.find((t: { id: string }) => t.id === first.id)).toMatchObject({ status: 'failed', reason: 'unstable' });
    // history is never deleted by her
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE qatra_app');
      await expect(client.query('DELETE FROM qatra.tare_events')).rejects.toThrow(/permission denied/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
    const times = items.map((t: { requested_at: string }) => t.requested_at);
    expect(times).toEqual([...times].sort().reverse()); // newest first
  });

  it('never changes weights already recorded', async () => {
    await ingestionService.ingest(BOX, { v: 1, msg_id: '6-1', ts: TS, clock: 'ntp', type: 'measurement', batch_ref: '6-1', kind: 'flower_weight', unit: 'g', value: 9000 }, 'mqtt_live');
    const t = (await tare()).body;
    await ingestionService.ingest(BOX, answer({ request_id: t.id, status: 'done', removed_g: 900 }), 'mqtt_live');
    const w = await getPool().query(`SELECT value::text FROM qatra.measurements WHERE kind = 'flower_weight'`);
    expect(w.rows).toEqual([{ value: '9.000' }]);
  });

  it('asking again before the box answers returns the same request (one command)', async () => {
    const a = (await tare()).body;
    const b = (await tare()).body;
    expect(b.id).toBe(a.id);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('a duplicate answer is ignored; an answer to an unknown request is refused but acknowledged', async () => {
    const t = (await tare()).body;
    const msg = answer({ request_id: t.id, status: 'done', removed_g: 500 });
    expect((await ingestionService.ingest(BOX, msg, 'mqtt_live')).status).toBe('accepted');
    expect((await ingestionService.ingest(BOX, msg, 'mqtt_backlog')).status).toBe('duplicate');
    const late = await ingestionService.ingest(BOX, answer({ request_id: t.id, status: 'failed', reason: 'busy' }), 'mqtt_live');
    expect(late).toMatchObject({ status: 'rejected', reason: 'unknown_tare_request', ack: true });
    const ghost = await ingestionService.ingest(BOX, answer({ request_id: '00000000-0000-4000-8000-000000000999', status: 'done' }), 'mqtt_live');
    expect(ghost).toMatchObject({ status: 'rejected', ack: true });
    expect((await history()).body.items).toHaveLength(1);
  });

  it('a request without answer for a minute shows as "no answer"', async () => {
    const t = (await tare()).body;
    await getPool().query(`UPDATE qatra.tare_events SET requested_at = now() - interval '61 seconds' WHERE id = $1`, [t.id]);
    expect((await history()).body.items[0].status).toBe('no_answer');
    // and she may ask again: a new request is sent
    const again = (await tare()).body;
    expect(again.id).not.toBe(t.id);
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('refuses while the box is not connected (nothing recorded, nothing sent)', async () => {
    await getPool().query('UPDATE qatra.devices SET online = false WHERE id = $1', [DEV_SIM_DEVICE.id]);
    const res = await tare();
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'BOX_OFFLINE', voice_key: 'err_box_offline' });
    expect(sent).not.toHaveBeenCalled();
    expect((await history()).body.items).toEqual([]);
  });

  it("another producer can neither tare her box nor read its history", async () => {
    const tokenB = await login(B.code);
    const asB = { Authorization: `Bearer ${tokenB}` };
    expect((await tare(asB)).status).toBe(404);
    expect((await history(asB)).status).toBe(404);
    expect((await api().get('/api/v1/devices').set(asB)).body.items).toEqual([]);
    expect((await tare(asA(), 'nope')).status).toBe(404);
    expect(sent).not.toHaveBeenCalled();
  });
});
