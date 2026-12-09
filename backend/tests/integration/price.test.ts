import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { todayInTunisia } from '../../src/domain/dates.js';
import { adminService as admin } from '../../src/modules/admin/admin.service.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;
const today = todayInTunisia();

describe('Price suggestion (§2.6)', () => {
  let tokenA: string;
  let tokenB: string;
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  const suggest = (t: string, query: string) => api().get(`/api/v1/price-suggestion?${query}`).set(as(t));
  const report = (t: string, price_tnd: number, market_name = 'سوق نابل') =>
    api().post('/api/v1/market-prices').set(as(t)).send({ product_type: 'zhar', market_name, volume_ml: 1000, price_tnd });
  /** One of Fatma's complete zhar batches: 10 kg of flowers, 11 kg of water → ratio 1.1. */
  const completeZharBatch = async () => {
    const res = await api().post('/api/v1/batches').set(as(tokenA))
      .send({ product_type: 'zhar', distilled_on: today, flowers_kg: 10, floral_water_kg: 11 });
    expect(res.status).toBe(201);
    return { id: res.body.id as string, ratio: String(res.body.ratio) };
  };

  beforeEach(async () => {
    await resetData();
    tokenA = await login(A.code);
    tokenB = await login(B.code);
  });
  afterEach(async () => {
    await getPool().query('UPDATE qatra.product_types SET ratio_min = NULL, ratio_max = NULL, cost_per_litre_tnd = NULL');
    await getPool().query("DELETE FROM qatra.market_events WHERE source = 'test'");
  });
  afterAll(closePool);

  it('needs a session, and a product or one of her batches', async () => {
    expect((await api().get('/api/v1/price-suggestion?product=zhar')).status).toBe(401);
    expect((await suggest(tokenA, 'product=mint')).status).toBe(400);
    expect((await suggest(tokenA, 'batch=not-an-id')).status).toBe(400);
    expect((await suggest(tokenA, '')).status).toBe(400);
  });

  it('suggests nothing without souk prices in the last 7 days (no default price)', async () => {
    const res = await suggest(tokenA, 'product=zhar');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ product_type: 'zhar', today, reference: null, per_litre: null, per_bottle: [], concentrated: null });
  });

  it('is the 7-day souk median ±10 %, per litre and per bottle size', async () => {
    await report(tokenA, 18);
    await report(tokenB, 22, 'سوق قربة');
    const res = await suggest(tokenA, 'product=zhar');
    expect(res.body.reference).toEqual({ median_per_litre_millimes: 20_000, observations: 2, window_days: 7 });
    expect(res.body.per_litre).toEqual({ low: 18_000, mid: 20_000, high: 22_000, floor: null, floor_applied: false });
    expect(res.body.per_bottle).toEqual([
      { volume_ml: 250, low: 4_500, mid: 5_000, high: 5_500 },
      { volume_ml: 500, low: 9_000, mid: 10_000, high: 11_000 },
      { volume_ml: 1000, low: 18_000, mid: 20_000, high: 22_000 },
    ]);
  });

  it('ignores prices older than 7 days', async () => {
    await report(tokenA, 18);
    await getPool().query("UPDATE qatra.market_prices SET observed_on = observed_on - 8");
    expect((await suggest(tokenA, 'product=zhar')).body.reference).toBeNull();
  });

  it('keeps the souk price privacy rule: one other producer alone is not used', async () => {
    await report(tokenA, 18);
    expect((await suggest(tokenA, 'product=zhar')).body.reference).toMatchObject({ median_per_litre_millimes: 18_000 }); // her own
    expect((await suggest(tokenB, 'product=zhar')).body.reference).toBeNull(); // Fatma's alone
  });

  it('adds 20 % during a demand peak', async () => {
    await report(tokenA, 20);
    await getPool().query(
      `INSERT INTO qatra.market_events (name_ar, name_fr, name_en, kind, starts_on, ends_on, source)
       VALUES ('رمضان', 'Ramadan', 'Ramadan', 'peak', $1::date - 1, $1::date + 1, 'test')`,
      [today],
    );
    const res = await suggest(tokenA, 'product=zhar');
    expect(res.body.peak).toEqual({ name_ar: 'رمضان', name_fr: 'Ramadan', name_en: 'Ramadan' });
    expect(res.body.per_litre.mid).toBe(24_000);
  });

  it('adds 5 % for her batch when its ratio is in the lowest third of the product range', async () => {
    await report(tokenA, 20);
    const batch = await completeZharBatch();
    const r = Number(batch.ratio);
    let res = await suggest(tokenA, `batch=${batch.id}`);
    expect(res.body).toMatchObject({ batch_id: batch.id, product_type: 'zhar', concentrated: null }); // no range set
    expect(res.body.per_litre.mid).toBe(20_000);

    await admin.setRatioLimit('zhar', 'min', Math.floor((r - 0.05) * 1000) / 1000);
    await admin.setRatioLimit('zhar', 'max', Math.ceil((r + 0.6) * 1000) / 1000);
    res = await suggest(tokenA, `batch=${batch.id}`);
    expect(res.body.concentrated).toBe(true);
    expect(res.body.per_litre.mid).toBe(21_000);

    await admin.setRatioLimit('zhar', 'min', Math.floor((r - 0.6) * 1000) / 1000);
    await admin.setRatioLimit('zhar', 'max', Math.ceil((r + 0.05) * 1000) / 1000);
    res = await suggest(tokenA, `batch=${batch.id}`);
    expect(res.body.concentrated).toBe(false);
  });

  it('never suggests below the production cost × 1.10 set by the admin', async () => {
    await report(tokenA, 20);
    await admin.setProductCost('zhar', 20);
    const res = await suggest(tokenA, 'product=zhar');
    expect(res.body.cost_per_litre_millimes).toBe(20_000);
    expect(res.body.per_litre).toEqual({ low: 22_000, mid: 22_000, high: 24_200, floor: 22_000, floor_applied: true });
    await expect(admin.setProductCost('zhar', -1)).rejects.toThrow(/above 0/);
    await expect(admin.setProductCost('mint', 5)).rejects.toThrow(/Product/);
  });

  it("does not open another producer's batch", async () => {
    const batch = await completeZharBatch();
    expect((await suggest(tokenB, `batch=${batch.id}`)).status).toBe(404);
  });
});
