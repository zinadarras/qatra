import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { todayInTunisia } from '../../src/domain/dates.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;
const today = todayInTunisia();
const setRange = (product: string, min: number | null, max: number | null) =>
  getPool().query('UPDATE qatra.product_types SET ratio_min = $2, ratio_max = $3 WHERE code = $1', [product, min, max]);

describe('"To check" ratio flag (her own view only)', () => {
  let token: string;
  const asA = () => ({ Authorization: `Bearer ${token}` });
  const create = async (flowers_kg: number, floral_water_kg: number, product_type = 'zhar', headers = asA()) => {
    const res = await api().post('/api/v1/batches').set(headers).send({ product_type, distilled_on: today, flowers_kg, floral_water_kg });
    expect(res.status).toBe(201);
    return res.body;
  };
  /** Five ordinary zhar batches: ratios 1.08 … 1.12 (mean 1.10, SD ≈ 0.0158; 2.5 SD ≈ 0.04). */
  const usualHistory = async () => {
    for (const water of [10.8, 10.9, 11.0, 11.1, 11.2]) await create(10, water);
  };

  beforeEach(async () => {
    await resetData();
    token = await login(A.code);
  });
  // product_types is reference data, not reset between tests: put it back.
  afterEach(async () => {
    for (const p of ['zhar', 'ward', 'atarchia']) await setRange(p, null, null);
  });
  afterAll(closePool);

  it('with no range and fewer than 5 earlier batches, nothing is flagged', async () => {
    for (const water of [10.8, 11.0, 11.2, 11.0]) await create(10, water);
    const b = await create(10, 30);
    expect(b.ratio_check).toEqual({
      flagged: false, reason: null, high: false, range: { min: null, max: null }, usual: { batches: 4, mean: 1.1 },
    });
  });

  it('flags a ratio far above her own usual (more than 2.5 SD, 5+ batches): possible added water', async () => {
    await usualHistory();
    const watered = await create(10, 13); // 1.30
    expect(watered.ratio_check).toMatchObject({ flagged: true, reason: 'above_usual', high: true, usual: { batches: 5, mean: 1.1 } });
    const normal = await create(10, 11.05);
    expect(normal.ratio_check.flagged).toBe(false);
  });

  it('flags a ratio far below her usual too (a weighing mistake?), not as added water', async () => {
    await usualHistory();
    const low = await create(10, 9);
    expect(low.ratio_check).toMatchObject({ flagged: true, reason: 'below_usual', high: false });
  });

  it('her history is per product and her own: another product or producer does not count', async () => {
    await usualHistory();
    expect((await create(10, 13, 'ward')).ratio_check).toMatchObject({ flagged: false, usual: { batches: 0, mean: null } });
    const tokenB = await login(B.code);
    const theirs = await create(10, 13, 'zhar', { Authorization: `Bearer ${tokenB}` });
    expect(theirs.ratio_check).toMatchObject({ flagged: false, usual: { batches: 0 } });
  });

  it("flags a ratio outside the product's range, both ways, in the list, detail and dashboard", async () => {
    await setRange('zhar', 0.8, 1.5);
    const high = await create(10, 16);
    const low = await create(10, 7);
    const ok = await create(10, 15); // exactly the maximum: inside
    expect(high.ratio_check).toMatchObject({ flagged: true, reason: 'above_range', high: true, range: { min: 0.8, max: 1.5 } });
    expect(low.ratio_check).toMatchObject({ flagged: true, reason: 'below_range', high: false });
    expect(ok.ratio_check.flagged).toBe(false);

    expect((await api().get(`/api/v1/batches/${high.id}`).set(asA())).body.ratio_check.flagged).toBe(true);
    const list = await api().get('/api/v1/batches').set(asA());
    const flagged = list.body.items.filter((b: { ratio_check: { flagged: boolean } }) => b.ratio_check.flagged).map((b: { id: string }) => b.id);
    expect(flagged.sort()).toEqual([high.id, low.id].sort());
    const dash = await api().get('/api/v1/dashboard').set(asA());
    expect(dash.body.recent_batches.find((b: { id: string }) => b.id === high.id).ratio_check.flagged).toBe(true);
  });

  it('a new range applies to batches already recorded, and correcting the weight clears the flag', async () => {
    const b = await create(10, 16);
    expect(b.ratio_check.flagged).toBe(false);
    await setRange('zhar', null, 1.5);
    expect((await api().get(`/api/v1/batches/${b.id}`).set(asA())).body.ratio_check.flagged).toBe(true);
    const fixed = await api().post(`/api/v1/batches/${b.id}/measurements`).set(asA()).send({ kind: 'floral_water_weight', value_kg: 14 });
    expect(fixed.status).toBe(200);
    expect(fixed.body.ratio_check.flagged).toBe(false);
  });

  it('is never shown to buyers on the public bottle page', async () => {
    await setRange('zhar', null, 1.5);
    const b = await create(10, 16);
    const [bottle] = (await api().post(`/api/v1/batches/${b.id}/bottles`).set(asA()).send({ count: 1, volume_ml: 500 })).body;
    const res = await api().get(`/api/v1/public/bottles/${bottle.public_url.split('/p/')[1]}`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/ratio_check|flagged|usual|ratio_max/);
  });
});
