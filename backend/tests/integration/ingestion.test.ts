import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { ingestionService } from '../../src/modules/ingestion/ingestion.service.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;
const BOX = 'box-test-1';
const TS = Math.floor(Date.parse('2026-04-10T09:00:00Z') / 1000);

const env = (msgId: string, extra: object) => ({ v: 1, msg_id: msgId, ts: TS, clock: 'ntp', ...extra });
const weight = (msgId: string, kind: string, grams: number, ref = '7-1') =>
  env(msgId, { type: 'measurement', batch_ref: ref, kind, unit: 'g', value: grams });
const start = (msgId: string, product?: string, ref = '7-1') =>
  env(msgId, { type: 'event', event: 'batch_start', batch_ref: ref, ...(product ? { product_type: product } : {}) });

async function addBox(workshopId: string | null, username = BOX, kind = 'still_box'): Promise<string> {
  const r = await getPool().query<{ id: string }>(
    `INSERT INTO qatra.devices (kind, hardware_id, mqtt_username, workshop_id) VALUES ($1, $2, $2, $3) RETURNING id`,
    [kind, username, workshopId],
  );
  return r.rows[0]!.id;
}

describe('Device ingestion (same batch system as manual entry)', () => {
  beforeEach(resetData);
  afterAll(closePool);

  it('a full box distillation appears in her history with the backend ratio', async () => {
    await addBox(A.workshop.id);
    const results = [
      await ingestionService.ingest(BOX, start('7-1', 'zhar'), 'mqtt_live'),
      await ingestionService.ingest(BOX, weight('7-2', 'flower_weight', 12_450), 'mqtt_live'),
      await ingestionService.ingest(BOX, env('7-3', { type: 'measurement', batch_ref: '7-1', kind: 'cooling_water_temp', unit: 'c_centi', value: 4150 }), 'mqtt_live'),
      await ingestionService.ingest(BOX, weight('7-4', 'floral_water_weight', 13_200), 'mqtt_live'),
    ];
    expect(results.map((r) => r.status)).toEqual(['accepted', 'accepted', 'accepted', 'accepted']);
    expect(results.every((r) => r.ack)).toBe(true);
    expect(results[3]!.completedBatchRef).toBe('7-1');

    const token = await login(A.code);
    const list = await api().get('/api/v1/batches').set('Authorization', `Bearer ${token}`);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({
      origin: 'device',
      product_type: 'zhar',
      distilled_on: '2026-04-10',
      flowers_kg: 12.45,
      floral_water_kg: 13.2,
      ratio: 1.0602,
      status: 'complete',
    });
    const detail = await api().get(`/api/v1/batches/${list.body.items[0].id}`).set('Authorization', `Bearer ${token}`);
    const temp = detail.body.measurements.find((m: { kind: string }) => m.kind === 'cooling_water_temp');
    expect(temp).toMatchObject({ value: 41.5, unit: 'celsius', source: 'device_mqtt', time_quality: 'device_ntp' });

    // and the other producer sees nothing
    const tokenB = await login(B.code);
    expect((await api().get('/api/v1/batches').set('Authorization', `Bearer ${tokenB}`)).body.items).toEqual([]);
  });

  it('ignores the same message arriving twice, even through another transport', async () => {
    await addBox(A.workshop.id);
    await ingestionService.ingest(BOX, weight('7-2', 'flower_weight', 10_000), 'mqtt_live');
    const again = await ingestionService.ingest(BOX, weight('7-2', 'flower_weight', 10_000), 'mqtt_backlog');
    const viaPhone = await ingestionService.ingest(BOX, weight('7-2', 'flower_weight', 10_000), 'ble_relay');
    expect([again.status, viaPhone.status]).toEqual(['duplicate', 'duplicate']);
    expect(again.ack).toBe(true);
    const n = await getPool().query('SELECT count(*)::int AS n FROM qatra.measurements');
    expect(n.rows[0].n).toBe(1);
  });

  it('a batch started offline is created on first sight, keeps its date-less time honestly, and is created once', async () => {
    await addBox(A.workshop.id);
    const offline = (m: object) => ({ ...m, ts: null, clock: 'none', backlog: true });
    const results = await ingestionService.ingestMany(
      BOX,
      [offline(weight('9-1', 'flower_weight', 5_000, '9-1')), offline(weight('9-2', 'floral_water_weight', 4_000, '9-1'))],
      'mqtt_backlog',
    );
    expect(results.map((r) => r.status)).toEqual(['accepted', 'accepted']);
    const rows = await getPool().query(
      `SELECT b.status, b.product_type, b.ratio::text, m.measured_at, m.time_quality
         FROM qatra.distillation_batches b JOIN qatra.measurements m ON m.batch_id = b.id`,
    );
    expect(rows.rows).toHaveLength(2);
    // product unknown (screen-less box): ratio is computed but the batch stays open
    expect(rows.rows[0]).toMatchObject({ status: 'open', product_type: null, ratio: '0.8000', measured_at: null, time_quality: 'server_received' });

    const sync = await getPool().query('SELECT channel, received, accepted, duplicates, rejected FROM qatra.sync_events');
    expect(sync.rows).toEqual([{ channel: 'mqtt_backlog', received: 2, accepted: 2, duplicates: 0, rejected: 0 }]);

    // the product arrives later → batch completes
    const later = await ingestionService.ingest(BOX, start('9-3', 'ward', '9-1'), 'mqtt_live');
    expect(later).toMatchObject({ status: 'accepted', completedBatchRef: '9-1' });
    const b = await getPool().query('SELECT count(*)::int AS n, min(status) AS s FROM qatra.distillation_batches');
    expect(b.rows[0]).toEqual({ n: 1, s: 'complete' });
  });

  it('keeps data on the box (no ack) while the device is unknown or unassigned', async () => {
    const unknown = await ingestionService.ingest('nobody', weight('1-1', 'flower_weight', 1000), 'mqtt_live');
    expect(unknown).toMatchObject({ status: 'rejected', reason: 'unknown_device', ack: false });

    await addBox(null);
    const unassigned = await ingestionService.ingest(BOX, weight('1-1', 'flower_weight', 1000), 'mqtt_live');
    expect(unassigned).toMatchObject({ status: 'rejected', reason: 'device_unassigned', ack: false });
    const n = await getPool().query('SELECT count(*)::int AS n FROM qatra.distillation_batches');
    expect(n.rows[0].n).toBe(0);
  });

  it.each([
    [{ v: 2, msg_id: '1-1', type: 'heartbeat' }],
    [weight('1-1', 'flower_weight', 0)],
    [weight('1-1', 'flower_weight', 12.5)],
    [{ ...weight('1-1', 'flower_weight', 1000), unit: 'kg' }],
    [weight('bad id', 'flower_weight', 1000)],
    ['not json object'],
  ])('rejects malformed envelope %j', async (raw) => {
    await addBox(A.workshop.id);
    const r = await ingestionService.ingest(BOX, raw, 'mqtt_live');
    expect(r.status).toBe('rejected');
    const n = await getPool().query('SELECT count(*)::int AS n FROM qatra.measurements');
    expect(n.rows[0].n).toBe(0);
  });

  it('refuses new weights on a bottled batch but acknowledges so the box frees its memory', async () => {
    await addBox(A.workshop.id);
    await ingestionService.ingest(BOX, start('7-1', 'zhar'), 'mqtt_live');
    await getPool().query(
      `INSERT INTO qatra.bottles (batch_id, bottle_code, volume_ml) SELECT id, 'T-1', 1000 FROM qatra.distillation_batches`,
    );
    const r = await ingestionService.ingest(BOX, weight('7-2', 'flower_weight', 1000), 'mqtt_live');
    expect(r).toMatchObject({ status: 'rejected', reason: 'batch_locked', ack: true });
  });

  it('heartbeats mark the device as seen', async () => {
    const id = await addBox(A.workshop.id);
    const r = await ingestionService.ingest(BOX, { v: 1, msg_id: '3-9', type: 'heartbeat' }, 'mqtt_live');
    expect(r.status).toBe('accepted');
    const d = await getPool().query('SELECT online, last_seen_at FROM qatra.devices WHERE id = $1', [id]);
    expect(d.rows[0].online).toBe(true);
    expect(d.rows[0].last_seen_at).not.toBeNull();
  });
});
