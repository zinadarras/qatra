import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { todayInTunisia } from '../../src/domain/dates.js';
import { mqttService } from '../../src/modules/mqtt/mqtt.service.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;
const today = todayInTunisia();

describe('Online shop: offers, public catalogue, orders, tracking, reservation', () => {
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

  /** Fatma: a zhar batch decided "sell", with `count` bottles of 500 ml. */
  async function bottlesForSale(count: number, headers = asA()): Promise<void> {
    const b = await api().post('/api/v1/batches').set(headers)
      .send({ product_type: 'zhar', distilled_on: today, flowers_kg: 10, floral_water_kg: 10 });
    expect((await api().post(`/api/v1/batches/${b.body.id}/decision`).set(headers).send({ decision: 'sell' })).status).toBe(200);
    expect((await api().post(`/api/v1/batches/${b.body.id}/bottles`).set(headers).send({ count, volume_ml: 500 })).status).toBe(201);
  }
  const offer = (body: object = {}, headers = asA()) =>
    api().post('/api/v1/shop/offers').set(headers).send({ product_type: 'zhar', volume_ml: 500, price_tnd: 12.5, pickup: 'سوق نابل، الخميس', ...body });
  const order = (offer_id: string, body: object = {}) =>
    api().post('/api/v1/public/shop/orders').send({ offer_id, quantity: 1, buyer_name: 'Salma', buyer_phone: '+216 98 123 456', ...body });
  const setStatus = (id: string, status: string, headers = asA()) =>
    api().post(`/api/v1/orders/${id}/status`).set(headers).send({ status });
  const orders = async () => (await api().get('/api/v1/orders').set(asA())).body.items as Array<Record<string, unknown>>;
  const statusesOfBottles = async () =>
    (await getPool().query("SELECT status, count(*)::int AS n FROM qatra.bottles GROUP BY status ORDER BY status")).rows;

  describe('her offers', () => {
    it('creates an offer; available = her "sell" bottles in stock', async () => {
      await bottlesForSale(3);
      const res = await offer();
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ product_type: 'zhar', volume_ml: 500, price_millimes: 12_500, active: true, available: 3, ready_bottles: 3, waiting_orders: 0 });
      expect((await api().get('/api/v1/shop/offers').set(asA())).body).toHaveLength(1);
    });

    it('one offer per product and size; changes go through PATCH', async () => {
      const first = await offer();
      expect((await offer()).body.error.code).toBe('OFFER_EXISTS');
      const res = await api().patch(`/api/v1/shop/offers/${first.body.id}`).set(asA()).send({ price_tnd: 14, active: false });
      expect(res.body).toMatchObject({ price_millimes: 14_000, active: false });
      expect((await api().patch(`/api/v1/shop/offers/${first.body.id}`).set(asA()).send({})).status).toBe(400);
    });

    it("another producer can neither see nor change her offer", async () => {
      const first = await offer();
      expect((await api().get('/api/v1/shop/offers').set(asB())).body).toEqual([]);
      expect((await api().patch(`/api/v1/shop/offers/${first.body.id}`).set(asB()).send({ price_tnd: 1 })).status).toBe(404);
    });

    it('rejects a size that is not offered and a bad price', async () => {
      expect((await offer({ volume_ml: 330 })).status).toBe(400);
      expect((await offer({ price_tnd: 0 })).status).toBe(400);
      expect((await offer({ price_tnd: 1.2345 })).status).toBe(400);
    });
  });

  describe('public catalogue and ordering', () => {
    it('lists only offers with bottles, with her village and indicative ratio, never her name', async () => {
      await offer(); // no bottles yet
      expect((await api().get('/api/v1/public/shop')).body).toEqual([]);
      await bottlesForSale(2);
      const res = await api().get('/api/v1/public/shop?product=zhar');
      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        expect.objectContaining({ product_type: 'zhar', volume_ml: 500, price_millimes: 12_500, available: 2, locality: 'Dar Chaabane', ratio: 1 }),
      ]);
      expect(JSON.stringify(res.body)).not.toMatch(/Fatma|Dar Fatma/);
      expect((await api().get('/api/v1/public/shop?product=ward')).body).toEqual([]);
    });

    it('an order waits for her answer and holds the bottles; tracking shows no names', async () => {
      const spy = vi.spyOn(mqttService, 'sendCommand').mockImplementation(() => undefined);
      await bottlesForSale(2);
      const o = await offer();
      const res = await order(o.body.id, { quantity: 2, message: 'Merci' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ status: 'pending', total_millimes: 25_000, pickup: 'سوق نابل، الخميس' });
      expect(res.body.tracking_code).toMatch(/^C-[2-9A-HJ-NP-Z]{8}$/);
      expect(spy).toHaveBeenCalledWith('sim-box-001', { v: 1, type: 'play_voice', voice_key: 'order_received' });
      spy.mockRestore();

      // Nothing left to order while she has not answered.
      expect((await api().get('/api/v1/public/shop')).body).toEqual([]);
      expect((await order(o.body.id)).body.error).toMatchObject({ code: 'NOT_ENOUGH_BOTTLES', voice_key: 'err_not_enough_bottles' });

      const track = await api().get(`/api/v1/public/orders/${res.body.tracking_code.toLowerCase()}`);
      expect(track.status).toBe(200);
      expect(track.body).toMatchObject({ status: 'pending', quantity: 2, total_millimes: 25_000, locality: 'Dar Chaabane' });
      expect(JSON.stringify(track.body)).not.toMatch(/Salma|98 123|Fatma/);

      const mine = await orders();
      expect(mine[0]).toMatchObject({ source: 'shop', buyer_name: 'Salma', buyer_message: 'Merci', unit_price_millimes: 12_500, total_millimes: 25_000 });
    });

    it('unknown or inactive offers and unknown codes', async () => {
      const o = await offer();
      await api().patch(`/api/v1/shop/offers/${o.body.id}`).set(asA()).send({ active: false });
      expect((await order(o.body.id)).body.error.code).toBe('OFFER_UNAVAILABLE');
      expect((await order('00000000-0000-4000-8000-000000000000')).status).toBe(404);
      expect((await api().get('/api/v1/public/orders/C-23456789')).status).toBe(404);
      expect((await api().get('/api/v1/public/orders/nonsense')).status).toBe(404);
    });

    it('limits bursts of orders from one phone number', async () => {
      await bottlesForSale(10);
      const o = await offer();
      for (let i = 0; i < 5; i++) expect((await order(o.body.id)).status).toBe(201);
      expect((await order(o.body.id)).body.error.code).toBe('TOO_MANY_ATTEMPTS');
      expect((await order(o.body.id, { buyer_phone: '+216 22 000 111' })).status).toBe(201);
    });
  });

  describe('her answer moves the bottles', () => {
    it('accept reserves them (not taken to the souk); cancel puts them back', async () => {
      await bottlesForSale(3);
      const o = await offer();
      await order(o.body.id, { quantity: 2 });
      const id = (await orders())[0]!.id as string;

      expect((await setStatus(id, 'confirmed')).status).toBe(200);
      expect(await statusesOfBottles()).toEqual([{ status: 'in_stock', n: 1 }, { status: 'reserved', n: 2 }]);
      const souk = (await api().get('/api/v1/souk').set(asA())).body;
      expect(souk.available).toEqual([{ product_type: 'zhar', volume_ml: 500, count: 1 }]);

      expect((await setStatus(id, 'cancelled')).status).toBe(200);
      expect(await statusesOfBottles()).toEqual([{ status: 'in_stock', n: 3 }]);
    });

    it('collected: the bottles are sold at the price frozen at ordering time', async () => {
      await bottlesForSale(2);
      const o = await offer();
      await order(o.body.id, { quantity: 2 });
      await api().patch(`/api/v1/shop/offers/${o.body.id}`).set(asA()).send({ price_tnd: 20 }); // later price change
      const id = (await orders())[0]!.id as string;
      await setStatus(id, 'ready');
      expect((await setStatus(id, 'collected')).body).toMatchObject({ status: 'collected', total_millimes: 25_000 });

      expect(await statusesOfBottles()).toEqual([{ status: 'sold', n: 2 }]);
      const earnings = (await api().get('/api/v1/earnings').set(asA())).body;
      expect(earnings.by_channel).toEqual([{ channel: 'shop', bottles: 2, total_tnd: 25 }]);
      expect((await getPool().query("SELECT count(*)::int AS n FROM qatra.stock_movements WHERE movement = 'sold' AND order_id = $1", [id])).rows[0].n).toBe(2);
    });

    it('cannot accept when the bottles are gone meanwhile (taken to the souk)', async () => {
      await bottlesForSale(1);
      const o = await offer();
      await order(o.body.id);
      const day = await api().post('/api/v1/souk').set(asA()).send({ market_name: 'سوق' });
      // Taking it to the souk is still possible: the order is only waiting for her answer.
      await api().post(`/api/v1/souk/${day.body.id}/take`).set(asA()).send({ lines: [{ product_type: 'zhar', volume_ml: 500, count: 1 }] });
      const id = (await orders())[0]!.id as string;
      expect((await setStatus(id, 'confirmed')).body.error).toMatchObject({ code: 'NOT_ENOUGH_BOTTLES', details: { available: 0 } });
      expect((await orders())[0]!.status).toBe('pending');
    });

    it("another producer cannot answer her order", async () => {
      await bottlesForSale(1);
      const o = await offer();
      await order(o.body.id);
      const id = (await orders())[0]!.id as string;
      expect((await setStatus(id, 'confirmed', asB())).status).toBe(404);
    });
  });
});
