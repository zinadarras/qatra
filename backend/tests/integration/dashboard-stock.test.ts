import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;

describe('Dashboard and stock', () => {
  let tokenA: string;
  let tokenB: string;

  beforeEach(async () => {
    await resetData();
    tokenA = await login(A.code);
    tokenB = await login(B.code);
  });
  afterAll(closePool);

  const get = (path: string, token: string) => api().get(path).set('Authorization', `Bearer ${token}`);
  const create = (body: object) =>
    api().post('/api/v1/batches').set('Authorization', `Bearer ${tokenA}`).send(body);

  it('returns realistic empty values for a new producer', async () => {
    const res = await get('/api/v1/dashboard', tokenB);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      workshop: { id: B.workshop.id, name: B.workshop.name, public_locality: B.workshop.locality },
      recent_batches: [],
      totals: { batches: 0, flowers_kg: 0, floral_water_kg: 0 },
      by_product: [
        { product_type: 'zhar', batches: 0, floral_water_kg: 0, avg_ratio: null },
        { product_type: 'ward', batches: 0, floral_water_kg: 0, avg_ratio: null },
        { product_type: 'atarchia', batches: 0, floral_water_kg: 0, avg_ratio: null },
      ],
      stock: { bottles_in_stock: 0 },
      attention: { batches_to_decide: 0, new_orders: 0, souk_open: false },
    });
  });

  it('aggregates her production on the server', async () => {
    await create({ product_type: 'zhar', distilled_on: '2026-04-01', flowers_kg: 10, floral_water_kg: 10 });
    await create({ product_type: 'zhar', distilled_on: '2026-04-02', flowers_kg: 10, floral_water_kg: 12 });
    await create({ product_type: 'ward', distilled_on: '2026-05-01', flowers_kg: 4 }); // open: no ratio yet
    const res = await get('/api/v1/dashboard', tokenA);
    expect(res.body.totals).toEqual({ batches: 3, flowers_kg: 24, floral_water_kg: 22 });
    expect(res.body.by_product[0]).toEqual({ product_type: 'zhar', batches: 2, floral_water_kg: 22, avg_ratio: 1.1 });
    expect(res.body.by_product[1]).toEqual({ product_type: 'ward', batches: 1, floral_water_kg: 0, avg_ratio: null });
    expect(res.body.recent_batches.map((b: { distilled_on: string }) => b.distilled_on)).toEqual([
      '2026-05-01',
      '2026-04-02',
      '2026-04-01',
    ]);
    // the other producer is unaffected
    expect((await get('/api/v1/dashboard', tokenB)).body.totals.batches).toBe(0);
  });

  it('stock is empty until bottles are generated', async () => {
    await create({ product_type: 'zhar', distilled_on: '2026-04-01', flowers_kg: 10, floral_water_kg: 10 });
    const res = await get('/api/v1/stock', tokenA);
    expect(res.status).toBe(200);
    expect(res.body.bottles_in_stock).toBe(0);
    expect(res.body.bottles).toEqual([]);
    expect(res.body.by_product).toHaveLength(3);
  });

  it('counts bottles traceable to their batch, only her own', async () => {
    const batch = await create({ product_type: 'ward', distilled_on: '2026-05-01', flowers_kg: 4, floral_water_kg: 3 });
    await getPool().query(
      `INSERT INTO qatra.bottles (batch_id, bottle_code, volume_ml, status) VALUES
         ($1, 'T-1', 1000, 'in_stock'), ($1, 'T-2', 500, 'in_stock'), ($1, 'T-3', 1000, 'sold')`,
      [batch.body.id],
    );
    const res = await get('/api/v1/stock', tokenA);
    expect(res.body.bottles_in_stock).toBe(2);
    expect(res.body.by_product[1]).toEqual({ product_type: 'ward', bottles_in_stock: 2, volume_ml_in_stock: 1500 });
    expect(res.body.bottles).toHaveLength(3);
    expect(res.body.bottles[0].batch).toEqual({ id: batch.body.id, batch_code: batch.body.batch_code });
    expect((await get('/api/v1/stock', tokenB)).body.bottles).toEqual([]);
  });
});
