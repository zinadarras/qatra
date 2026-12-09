import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { todayInTunisia } from '../../src/domain/dates.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;
const today = todayInTunisia();

describe('Where to sell: souk prices, public prices, advice, calendar', () => {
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

  const report = (headers: Record<string, string>, body: object) =>
    api().post('/api/v1/market-prices').set(headers).send({ product_type: 'zhar', market_name: 'سوق نابل', volume_ml: 500, price_tnd: 12, ...body });
  const whereToSell = (headers: Record<string, string>, product = 'zhar') => api().get(`/api/v1/where-to-sell?product=${product}`).set(headers);

  it('needs a session and a known product', async () => {
    expect((await api().get('/api/v1/where-to-sell?product=zhar')).status).toBe(401);
    expect((await whereToSell(asA(), 'mint')).status).toBe(400);
  });

  it('a reported bottle price becomes a price per litre', async () => {
    const res = await report(asA(), { volume_ml: 250, price_tnd: 7.5 });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ price_per_litre_millimes: 30_000, observed_on: today });
  });

  it('rejects a bottle size that is not offered and a negative price', async () => {
    expect((await report(asA(), { volume_ml: 333 })).status).toBe(400);
    expect((await report(asA(), { price_tnd: -1 })).status).toBe(400);
  });

  it('her own reports are shown to her; to others only once two producers saw the souk', async () => {
    await report(asA(), { price_tnd: 12 });
    expect((await whereToSell(asA())).body.souk_prices).toEqual([
      { market_name: 'سوق نابل', price_per_litre_millimes: 24_000, observations: 1, last_seen_on: today },
    ]);
    // Privacy: Mounira does not see Fatma's price alone.
    expect((await whereToSell(asB())).body.souk_prices).toEqual([]);

    await report(asB(), { market_name: '  سوق   نابل ', price_tnd: 14 }); // same souk, typed differently
    const seen = (await whereToSell(asB())).body.souk_prices;
    expect(seen).toEqual([{ market_name: expect.any(String), price_per_litre_millimes: 26_000, observations: 2, last_seen_on: today }]);
  });

  it('a second report the same day replaces her first one (no flooding)', async () => {
    await report(asA(), { price_tnd: 10 });
    await report(asA(), { price_tnd: 12 });
    const prices = (await whereToSell(asA())).body.souk_prices;
    expect(prices[0]).toMatchObject({ observations: 1, price_per_litre_millimes: 24_000 });
  });

  it('a producer can neither read nor write reports as someone else (RLS)', async () => {
    await report(asA(), {});
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE qatra_app');
      await client.query("SELECT set_config('qatra.producer_id', $1, true)", [B.id]);
      expect((await client.query('SELECT * FROM qatra.market_prices')).rowCount).toBe(0);
      await expect(
        client.query(
          `INSERT INTO qatra.market_prices (product_type, market_name, price_per_litre_tnd, observed_on, source, reporting_producer_id)
           VALUES ('zhar', 'x', 1, now(), 'producer_report', $1)`,
          [A.id],
        ),
      ).rejects.toThrow(/row-level security/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('closed souk days count as observed prices (one per day and size)', async () => {
    const batch = await api().post('/api/v1/batches').set(asA())
      .send({ product_type: 'zhar', distilled_on: today, flowers_kg: 10, floral_water_kg: 10 });
    await api().post(`/api/v1/batches/${batch.body.id}/decision`).set(asA()).send({ decision: 'sell' });
    await api().post(`/api/v1/batches/${batch.body.id}/bottles`).set(asA()).send({ count: 3, volume_ml: 500 });
    const day = await api().post('/api/v1/souk').set(asA()).send({ market_name: 'سوق قربة' });
    await api().post(`/api/v1/souk/${day.body.id}/take`).set(asA()).send({ lines: [{ product_type: 'zhar', volume_ml: 500, count: 3 }] });
    await api().post(`/api/v1/souk/${day.body.id}/close`).set(asA())
      .send({ lines: [{ product_type: 'zhar', volume_ml: 500, returned: 0, price_tnd: 11 }] });

    expect((await whereToSell(asA())).body.souk_prices).toEqual([
      { market_name: 'سوق قربة', price_per_litre_millimes: 22_000, observations: 1, last_seen_on: today },
    ]);
  });

  it('public prices: recent published prices per channel, with sources', async () => {
    const body = (await whereToSell(asA(), 'zhar')).body;
    const direct = body.public_prices.find((p: { channel: string }) => p.channel === 'direct');
    // 2026 Nabeul 2 L at 55 DT (27.5 DT/L) and Kairouan 1 L at 30 DT; older years left out.
    expect(direct).toMatchObject({ observations: 3, min_per_litre_millimes: 20_000, max_per_litre_millimes: 30_000 });
    expect(direct.sources.length).toBeGreaterThan(0);
    expect(body.public_prices.map((p: { channel: string }) => p.channel)).toEqual(['direct', 'fair', 'online_shop', 'supermarket']);
  });

  it('gives search trends, an advice and the calendar', async () => {
    const body = (await whereToSell(asA(), 'zhar')).body;
    expect(body.trends).toMatchObject({ strong_months: [4, 5], source: 'Google Trends (Tunisia)' });
    expect(['sell_now', 'keep_some', 'any_time']).toContain(body.advice.kind);
    expect(body.calendar.length).toBeGreaterThan(0);
    // Geranium searches are too sparse to show.
    expect((await whereToSell(asA(), 'atarchia')).body.trends).toBeNull();
  });
});
