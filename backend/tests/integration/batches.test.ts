import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { todayInTunisia } from '../../src/domain/dates.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;
const today = todayInTunisia();

describe('Distillation batches', () => {
  let tokenA: string;
  let tokenB: string;
  const asA = () => ({ Authorization: `Bearer ${tokenA}` });
  const asB = () => ({ Authorization: `Bearer ${tokenB}` });

  beforeEach(async () => {
    await resetData();
    tokenA = await login(A.code);
    tokenB = await login(B.code);
  });
  afterAll(closePool);

  const create = (body: object, headers = asA()) => api().post('/api/v1/batches').set(headers).send(body);

  describe('creation and ratio', () => {
    it('creates a complete batch and calculates the ratio on the backend', async () => {
      const res = await create({ product_type: 'zhar', distilled_on: today, flowers_kg: 10, floral_water_kg: 11.26 });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        product_type: 'zhar',
        distilled_on: today,
        status: 'complete',
        origin: 'manual',
        flowers_kg: 10,
        floral_water_kg: 11.26,
        ratio: 1.126,
        ratio_indicative: true,
        ratio_formula_version: 1,
      });
      expect(res.body.batch_code).toMatch(/^\d{6}-[0-9A-Z]{4}$/);
      expect(res.body.completed_at).not.toBeNull();
    });

    it('ignores any ratio sent by the client', async () => {
      const res = await create({ product_type: 'ward', distilled_on: today, flowers_kg: 4, floral_water_kg: 3, ratio: 99 });
      expect(res.status).toBe(201);
      expect(res.body.ratio).toBe(0.75);
    });

    it('persists original measurements and the calculated ratio in PostgreSQL', async () => {
      const res = await create({ product_type: 'atarchia', distilled_on: today, flowers_kg: 3, floral_water_kg: 2 });
      const db = await getPool().query(
        `SELECT b.ratio::text, b.ratio_formula_version, b.workshop_id,
                (SELECT json_agg(json_build_object('kind', kind, 'value', value::text, 'source', source) ORDER BY kind)
                   FROM qatra.measurements m WHERE m.batch_id = b.id) AS ms
           FROM qatra.distillation_batches b WHERE b.id = $1`,
        [res.body.id],
      );
      expect(db.rows[0]).toEqual({
        ratio: '0.6667',
        ratio_formula_version: 1,
        workshop_id: A.workshop.id,
        ms: [
          { kind: 'floral_water_weight', value: '2.000', source: 'manual' },
          { kind: 'flower_weight', value: '3.000', source: 'manual' },
        ],
      });
    });

    it('creates an open batch when weights come later, then completes it', async () => {
      const open = await create({ product_type: 'zhar', distilled_on: today, flowers_kg: 12.5 });
      expect(open.status).toBe(201);
      expect(open.body).toMatchObject({ status: 'open', ratio: null, floral_water_kg: null, completed_at: null });

      const done = await api()
        .post(`/api/v1/batches/${open.body.id}/measurements`)
        .set(asA())
        .send({ kind: 'floral_water_weight', value_kg: 10 });
      expect(done.status).toBe(200);
      expect(done.body).toMatchObject({ status: 'complete', ratio: 0.8, flowers_kg: 12.5, floral_water_kg: 10 });
    });

    it('a correction supersedes the old value, keeps it for audit, and recalculates', async () => {
      const b = await create({ product_type: 'zhar', distilled_on: today, flowers_kg: 10, floral_water_kg: 10 });
      const fixed = await api()
        .post(`/api/v1/batches/${b.body.id}/measurements`)
        .set(asA())
        .send({ kind: 'flower_weight', value_kg: 8 });
      expect(fixed.body.ratio).toBe(1.25);

      const detail = await api().get(`/api/v1/batches/${b.body.id}`).set(asA());
      const flowers = detail.body.measurements.filter((m: { kind: string }) => m.kind === 'flower_weight');
      expect(flowers.map((m: { value: number; is_current: boolean }) => [m.value, m.is_current])).toEqual([
        [10, false],
        [8, true],
      ]);
    });

    it('is idempotent on client_ref (a retried request does not duplicate)', async () => {
      const body = { client_ref: randomUUID(), product_type: 'ward', distilled_on: today, flowers_kg: 5, floral_water_kg: 4 };
      const first = await create(body);
      const retry = await create(body);
      expect(first.status).toBe(201);
      expect(retry.status).toBe(200);
      expect(retry.body.id).toBe(first.body.id);
      const count = await getPool().query('SELECT count(*)::int AS n FROM qatra.distillation_batches');
      expect(count.rows[0].n).toBe(1);
    });
  });

  describe('validation', () => {
    it.each([
      [{ flowers_kg: 0, floral_water_kg: 5 }, 'INVALID_WEIGHT'],
      [{ flowers_kg: -2, floral_water_kg: 5 }, 'INVALID_WEIGHT'],
      [{ flowers_kg: 5, floral_water_kg: 0 }, 'INVALID_WEIGHT'],
      [{ flowers_kg: 5, floral_water_kg: 1.2345 }, 'INVALID_WEIGHT'],
      [{ flowers_kg: 1000.5, floral_water_kg: 5 }, 'INVALID_WEIGHT'],
      [{ flowers_kg: '5', floral_water_kg: 5 }, 'VALIDATION_FAILED'],
    ])('rejects weights %j', async (weights, code) => {
      const res = await create({ product_type: 'zhar', distilled_on: today, ...weights });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(code);
      const count = await getPool().query('SELECT count(*)::int AS n FROM qatra.distillation_batches');
      expect(count.rows[0].n).toBe(0); // nothing half-written
    });

    it.each([
      [{ product_type: 'jasmine' }],
      [{ product_type: undefined }],
      [{ distilled_on: '2026-02-30' }],
      [{ distilled_on: '10/04/2026' }],
      [{ distilled_on: '2999-01-01' }],
      [{ client_ref: 'not-a-uuid' }],
    ])('rejects %j', async (override) => {
      const res = await create({ product_type: 'zhar', distilled_on: today, flowers_kg: 1, ...override });
      expect(res.status).toBe(400);
    });

    it('rejects an invalid measurement kind', async () => {
      const b = await create({ product_type: 'zhar', distilled_on: today, flowers_kg: 1 });
      const res = await api()
        .post(`/api/v1/batches/${b.body.id}/measurements`)
        .set(asA())
        .send({ kind: 'cooling_water_temp', value_kg: 30 });
      expect(res.status).toBe(400);
    });
  });

  describe('history', () => {
    it('lists her batches newest first with all history fields', async () => {
      await create({ product_type: 'zhar', distilled_on: '2026-04-01', flowers_kg: 10, floral_water_kg: 9 });
      await create({ product_type: 'ward', distilled_on: '2026-05-10', flowers_kg: 4, floral_water_kg: 3 });
      const res = await api().get('/api/v1/batches').set(asA());
      expect(res.status).toBe(200);
      expect(res.body.items.map((b: { distilled_on: string }) => b.distilled_on)).toEqual(['2026-05-10', '2026-04-01']);
      expect(Object.keys(res.body.items[0])).toEqual(
        expect.arrayContaining(['id', 'batch_code', 'product_type', 'distilled_on', 'flowers_kg', 'floral_water_kg', 'ratio']),
      );
      expect(res.body.next_cursor).toBeNull();
    });

    it('paginates with a cursor without skipping or repeating', async () => {
      for (let i = 1; i <= 5; i++) {
        await create({ product_type: 'zhar', distilled_on: '2026-04-10', flowers_kg: i, floral_water_kg: 1 });
      }
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const res: { body: { items: { id: string }[]; next_cursor: string | null } } = await api()
          .get('/api/v1/batches')
          .query({ limit: 2, ...(cursor ? { cursor } : {}) })
          .set(asA());
        seen.push(...res.body.items.map((b: { id: string }) => b.id));
        cursor = res.body.next_cursor;
      } while (cursor);
      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
    });

    it('filters by product type', async () => {
      await create({ product_type: 'zhar', distilled_on: today, flowers_kg: 1 });
      await create({ product_type: 'ward', distilled_on: today, flowers_kg: 1 });
      const res = await api().get('/api/v1/batches').query({ product_type: 'ward' }).set(asA());
      expect(res.body.items.map((b: { product_type: string }) => b.product_type)).toEqual(['ward']);
    });

    it('opens one batch with its measurements', async () => {
      const b = await create({ product_type: 'zhar', distilled_on: today, flowers_kg: 10, floral_water_kg: 9 });
      const res = await api().get(`/api/v1/batches/${b.body.id}`).set(asA());
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(b.body.id);
      expect(res.body.measurements).toHaveLength(2);
      expect(res.body.measurements[0]).toMatchObject({ unit: 'kg', source: 'manual', time_quality: 'user_entered' });
    });
  });

  describe('isolation between producers', () => {
    it("never shows or modifies another producer's batch", async () => {
      const ofA = await create({ product_type: 'zhar', distilled_on: today, flowers_kg: 10, floral_water_kg: 9 });

      expect((await api().get('/api/v1/batches').set(asB())).body.items).toEqual([]);
      expect((await api().get(`/api/v1/batches/${ofA.body.id}`).set(asB())).status).toBe(404);
      const tamper = await api()
        .post(`/api/v1/batches/${ofA.body.id}/measurements`)
        .set(asB())
        .send({ kind: 'flower_weight', value_kg: 1 });
      expect(tamper.status).toBe(404);
      expect((await api().get(`/api/v1/batches/${ofA.body.id}`).set(asA())).body.flowers_kg).toBe(10);
    });

    it('treats a malformed id as not found', async () => {
      expect((await api().get('/api/v1/batches/not-a-uuid').set(asA())).status).toBe(404);
    });

    it('requires a session', async () => {
      expect((await api().get('/api/v1/batches')).status).toBe(401);
      expect((await api().post('/api/v1/batches').send({})).status).toBe(401);
    });
  });

  describe('traceability guards', () => {
    it('locks measurements once bottles exist for the batch', async () => {
      const b = await create({ product_type: 'zhar', distilled_on: today, flowers_kg: 10, floral_water_kg: 9 });
      await getPool().query(
        `INSERT INTO qatra.bottles (batch_id, bottle_code, volume_ml) VALUES ($1, 'TEST-1', 1000)`,
        [b.body.id],
      );
      const res = await api()
        .post(`/api/v1/batches/${b.body.id}/measurements`)
        .set(asA())
        .send({ kind: 'floral_water_weight', value_kg: 12 });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('BATCH_LOCKED');
    });

    it('refuses hand-typed weights on a batch measured by the still box', async () => {
      const device = await getPool().query<{ id: string }>(
        `INSERT INTO qatra.devices (kind, hardware_id, mqtt_username, workshop_id)
         VALUES ('still_box', 'hw-1', 'box-1', $1) RETURNING id`,
        [A.workshop.id],
      );
      const batch = await getPool().query<{ id: string }>(
        `INSERT INTO qatra.distillation_batches (workshop_id, product_type, batch_code, distilled_on, origin, device_id, device_batch_ref)
         VALUES ($1, 'zhar', 'DEV-1', $2, 'device', $3, '1-1') RETURNING id`,
        [A.workshop.id, today, device.rows[0]!.id],
      );
      const res = await api()
        .post(`/api/v1/batches/${batch.rows[0]!.id}/measurements`)
        .set(asA())
        .send({ kind: 'flower_weight', value_kg: 5 });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('MEASURED_BATCH');
    });
  });
});
