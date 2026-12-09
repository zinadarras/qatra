import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { todayInTunisia } from '../../src/domain/dates.js';
import { mqttService } from '../../src/modules/mqtt/mqtt.service.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;
const today = todayInTunisia();

describe('Selling loop: decide, bottle, souk, earnings, public page, pre-orders', () => {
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

  async function batch(body: object = {}, headers = asA()): Promise<string> {
    const res = await api()
      .post('/api/v1/batches')
      .set(headers)
      .send({ product_type: 'zhar', distilled_on: today, flowers_kg: 10, floral_water_kg: 10, ...body });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }
  const decide = (id: string, decision: string, headers = asA()) =>
    api().post(`/api/v1/batches/${id}/decision`).set(headers).send({ decision });
  const bottle = (id: string, count: number, volume_ml = 500, headers = asA()) =>
    api().post(`/api/v1/batches/${id}/bottles`).set(headers).send({ count, volume_ml });
  const tokenOf = (url: string) => url.split('/p/')[1]!;

  describe('sell or keep', () => {
    it('records her decision on a complete batch', async () => {
      const id = await batch();
      const res = await decide(id, 'sell');
      expect(res.status).toBe(200);
      expect(res.body.sale_decision).toBe('sell');
      expect((await decide(id, 'keep')).body.sale_decision).toBe('keep');
    });

    it('refuses a decision before both weights are known', async () => {
      const id = await batch({ floral_water_kg: undefined });
      const res = await decide(id, 'sell');
      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({ code: 'BATCH_NOT_COMPLETE', voice_key: 'err_batch_not_complete' });
    });

    it("cannot touch another producer's batch", async () => {
      const id = await batch();
      expect((await decide(id, 'sell', asB())).status).toBe(404);
      expect((await bottle(id, 1, 500, asB())).status).toBe(404);
      expect((await api().get(`/api/v1/batches/${id}/bottles`).set(asB())).status).toBe(404);
    });
  });

  describe('bottling and labels', () => {
    it('creates bottles with a printed code and a secret QR address, and locks the batch', async () => {
      const id = await batch();
      const res = await bottle(id, 3, 1000);
      expect(res.status).toBe(201);
      expect(res.body).toHaveLength(3);
      for (const b of res.body) {
        expect(b.bottle_code).toMatch(/^QT-[2-9A-HJ-NP-Z]{6}$/);
        expect(b.public_url).toMatch(/\/p\/[A-Za-z0-9_-]{22}$/);
        expect(b).toMatchObject({ volume_ml: 1000, status: 'in_stock', scans: 0 });
      }
      const list = await api().get(`/api/v1/batches/${id}/bottles`).set(asA());
      expect(list.body.bottles).toHaveLength(3);
      expect(list.body.available_ml).toBe(10_200 - 3000); // 10 kg × 1020 ml/kg (uncalibrated) − bottled

      const moves = await getPool().query(
        "SELECT count(*)::int AS n FROM qatra.stock_movements WHERE movement = 'bottled'",
      );
      expect(moves.rows[0].n).toBe(3);
      // the record printed on bottles can no longer change
      const fix = await api().post(`/api/v1/batches/${id}/measurements`).set(asA()).send({ kind: 'flower_weight', value_kg: 9 });
      expect(fix.status).toBe(409);
    });

    it('refuses more bottles than the floral water allows', async () => {
      const id = await batch({ floral_water_kg: 1 });
      const res = await bottle(id, 3, 500);
      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({ code: 'NOT_ENOUGH_WATER', details: { available_ml: 1020 } });
      expect((await bottle(id, 2, 500)).status).toBe(201);
    });

    it('accepts only the configured bottle sizes', async () => {
      const id = await batch();
      expect((await bottle(id, 1, 333)).status).toBe(400);
      expect((await bottle(id, 0, 500)).status).toBe(400);
    });

    it('cannot change to "keep" once bottles have left home', async () => {
      const id = await batch();
      await decide(id, 'sell');
      await bottle(id, 2);
      const day = await api().post('/api/v1/souk').set(asA()).send({ market_name: 'سوق نابل' });
      await api().post(`/api/v1/souk/${day.body.id}/take`).set(asA()).send({ lines: [{ product_type: 'zhar', volume_ml: 500, count: 1 }] });
      const res = await decide(id, 'keep');
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('BOTTLES_OUT');
    });
  });

  describe('souk day and earnings', () => {
    it('sold = taken − returned, at her price, and earnings add up', async () => {
      const sell = await batch();
      await decide(sell, 'sell');
      await bottle(sell, 5, 500);
      const keep = await batch({ product_type: 'ward' });
      await decide(keep, 'keep');
      await bottle(keep, 2, 500);

      let overview = await api().get('/api/v1/souk').set(asA());
      // only bottles she decided to sell are offered
      expect(overview.body.available).toEqual([{ product_type: 'zhar', volume_ml: 500, count: 5 }]);

      const day = await api().post('/api/v1/souk').set(asA()).send({ market_name: 'سوق نابل' });
      expect(day.status).toBe(201);
      expect((await api().post('/api/v1/souk').set(asA()).send({ market_name: 'آخر' })).body.error.code).toBe('SOUK_ALREADY_OPEN');

      const take = await api()
        .post(`/api/v1/souk/${day.body.id}/take`)
        .set(asA())
        .send({ lines: [{ product_type: 'zhar', volume_ml: 500, count: 4 }, { product_type: 'ward', volume_ml: 500, count: 2 }] });
      expect(take.body.lines).toEqual([
        { product_type: 'zhar', volume_ml: 500, requested: 4, count: 4 },
        { product_type: 'ward', volume_ml: 500, requested: 2, count: 0 }, // kept, not for sale
      ]);
      overview = await api().get('/api/v1/souk').set(asA());
      expect(overview.body.open.taken).toEqual([{ product_type: 'zhar', volume_ml: 500, count: 4 }]);

      // a missing price line is refused
      const bad = await api().post(`/api/v1/souk/${day.body.id}/close`).set(asA()).send({ lines: [] });
      expect(bad.status).toBe(400);

      const close = await api()
        .post(`/api/v1/souk/${day.body.id}/close`)
        .set(asA())
        .send({ lines: [{ product_type: 'zhar', volume_ml: 500, returned: 1, price_tnd: 12.5 }] });
      expect(close.body).toEqual({ sold: 3, returned: 1, total_tnd: 37.5 });

      const statuses = await getPool().query(
        `SELECT bo.status, count(*)::int AS n FROM qatra.bottles bo WHERE bo.batch_id = $1 GROUP BY bo.status ORDER BY bo.status`,
        [sell],
      );
      expect(statuses.rows).toEqual([{ status: 'in_stock', n: 2 }, { status: 'sold', n: 3 }]);

      const earnings = await api().get('/api/v1/earnings').set(asA());
      expect(earnings.body).toMatchObject({
        month: today.slice(0, 7),
        month_tnd: 37.5,
        total_tnd: 37.5,
        bottles_sold: 3,
        by_product: [{ product_type: 'zhar', bottles: 3, total_tnd: 37.5 }],
        by_channel: [{ channel: 'souk', bottles: 3, total_tnd: 37.5 }],
      });
      expect((await api().get('/api/v1/earnings').set(asB())).body.total_tnd).toBe(0);

      const history = (await api().get('/api/v1/souk').set(asA())).body;
      expect(history.open).toBeNull();
      expect(history.history[0]).toMatchObject({ market_name: 'سوق نابل', total_tnd: 37.5, sold: 3 });
      expect((await api().post(`/api/v1/souk/${day.body.id}/close`).set(asA()).send({ lines: [] })).body.error.code).toBe('SOUK_CLOSED');
    });

    it('adds prices in millimes without rounding errors', async () => {
      const id = await batch();
      await decide(id, 'sell');
      await bottle(id, 3, 250);
      const day = await api().post('/api/v1/souk').set(asA()).send({ market_name: 'سوق' });
      await api().post(`/api/v1/souk/${day.body.id}/take`).set(asA()).send({ lines: [{ product_type: 'zhar', volume_ml: 250, count: 3 }] });
      const close = await api()
        .post(`/api/v1/souk/${day.body.id}/close`)
        .set(asA())
        .send({ lines: [{ product_type: 'zhar', volume_ml: 250, returned: 0, price_tnd: 0.1 }] });
      expect(close.body.total_tnd).toBe(0.3);
    });

    it("cannot use another producer's souk day", async () => {
      const day = await api().post('/api/v1/souk').set(asA()).send({ market_name: 'سوق' });
      expect((await api().post(`/api/v1/souk/${day.body.id}/close`).set(asB()).send({ lines: [] })).status).toBe(404);
    });
  });

  describe('public bottle page and pre-orders', () => {
    it('shows the batch record without any private data, and counts scans', async () => {
      const id = await batch({ flowers_kg: 10, floral_water_kg: 11.26 });
      const [b] = (await bottle(id, 1, 1000)).body;
      const res = await api().get(`/api/v1/public/bottles/${tokenOf(b.public_url)}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        bottle_code: b.bottle_code,
        product_type: 'zhar',
        volume_ml: 1000,
        distilled_on: today,
        ratio: 1.126,
        ratio_indicative: true,
        measured_by: 'manual',
        locality: A.workshop.locality,
        can_preorder: true,
      });
      const text = JSON.stringify(res.body);
      expect(text).not.toContain(A.name);
      expect(text).not.toContain(A.workshop.name);
      const scans = await getPool().query('SELECT scans FROM qatra.qr_codes');
      expect(scans.rows[0].scans).toBe(1);
    });

    it('answers 404 for unknown, malformed or revoked codes', async () => {
      expect((await api().get('/api/v1/public/bottles/abc')).status).toBe(404);
      expect((await api().get(`/api/v1/public/bottles/${'x'.repeat(22)}`)).status).toBe(404);
      const id = await batch();
      const [b] = (await bottle(id, 1)).body;
      await getPool().query('UPDATE qatra.qr_codes SET revoked_at = now()');
      expect((await api().get(`/api/v1/public/bottles/${tokenOf(b.public_url)}`)).status).toBe(404);
    });

    it('sends a pre-order to the producer who made the bottle, and announces it on her box', async () => {
      const spy = vi.spyOn(mqttService, 'sendCommand').mockImplementation(() => undefined);
      const id = await batch({ product_type: 'atarchia' });
      const [b] = (await bottle(id, 1, 500)).body;
      const res = await api()
        .post(`/api/v1/public/bottles/${tokenOf(b.public_url)}/preorders`)
        .send({ quantity: 2, buyer_name: 'Salma', buyer_phone: '+216 98 123 456', pickup_market: 'سوق نابل' });
      expect(res.status).toBe(201);
      expect(spy).toHaveBeenCalledWith(expect.any(String), { v: 1, type: 'play_voice', voice_key: 'order_received' });
      spy.mockRestore();

      const mine = await api().get('/api/v1/orders').set(asA());
      expect(mine.body.new_count).toBe(1);
      expect(mine.body.items[0]).toMatchObject({
        source: 'reorder', product_type: 'atarchia', quantity: 2, volume_ml: 500,
        buyer_name: 'Salma', buyer_phone: '+216 98 123 456', pickup_market: 'سوق نابل', status: 'pending',
      });
      expect((await api().get('/api/v1/orders').set(asB())).body.items).toEqual([]);

      const dash = await api().get('/api/v1/dashboard').set(asA());
      expect(dash.body.attention).toMatchObject({ new_orders: 1 });

      const orderId = mine.body.items[0].id;
      expect((await api().post(`/api/v1/orders/${orderId}/status`).set(asB()).send({ status: 'ready' })).status).toBe(404);
      expect((await api().post(`/api/v1/orders/${orderId}/status`).set(asA()).send({ status: 'ready' })).body.status).toBe('ready');
      expect((await api().post(`/api/v1/orders/${orderId}/status`).set(asA()).send({ status: 'collected' })).body.status).toBe('collected');
      expect((await api().post(`/api/v1/orders/${orderId}/status`).set(asA()).send({ status: 'ready' })).status).toBe(409);
    });

    it('validates the buyer form', async () => {
      const id = await batch();
      const [b] = (await bottle(id, 1)).body;
      const url = `/api/v1/public/bottles/${tokenOf(b.public_url)}/preorders`;
      expect((await api().post(url).send({ quantity: 0, buyer_name: 'Salma', buyer_phone: '98123456' })).status).toBe(400);
      expect((await api().post(url).send({ quantity: 1, buyer_name: 'Salma', buyer_phone: 'call me' })).status).toBe(400);
      expect((await api().post(url).send({ quantity: 1, buyer_name: 'S', buyer_phone: '98123456' })).status).toBe(400);
    });
  });

  it('dashboard lists batches waiting for a sell/keep decision', async () => {
    await batch();
    await batch({ floral_water_kg: undefined }); // not complete: nothing to decide yet
    const dash = await api().get('/api/v1/dashboard').set(asA());
    expect(dash.body.attention).toEqual({ batches_to_decide: 1, new_orders: 0, souk_open: false });
  });
});
