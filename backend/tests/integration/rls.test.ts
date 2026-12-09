import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool } from '../../src/db/pool.js';
import { withProducerTx, withSystemTx } from '../../src/db/tx.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;

/**
 * These tests bypass the backend services on purpose: they prove the DATABASE
 * itself refuses cross-producer access, even if a backend query forgot a filter.
 */
describe('Row Level Security (database level)', () => {
  let batchOfB: string;

  beforeAll(async () => {
    await resetData();
    batchOfB = await withSystemTx(async (db) => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO qatra.distillation_batches (workshop_id, product_type, batch_code, distilled_on, origin)
         VALUES ($1, 'ward', 'TEST-B-1', current_date, 'manual') RETURNING id`,
        [B.workshop.id],
      );
      return r.rows[0]!.id;
    });
  });
  afterAll(closePool);

  it('a producer sees only her own producer row and workshop', async () => {
    const res = await withProducerTx(A.id, async (db) => ({
      producers: (await db.query('SELECT id FROM qatra.producers')).rows,
      workshops: (await db.query('SELECT id FROM qatra.workshops')).rows,
    }));
    expect(res.producers).toEqual([{ id: A.id }]);
    expect(res.workshops).toEqual([{ id: A.workshop.id }]);
  });

  it("another producer's batch is invisible, even selected by id", async () => {
    const rows = await withProducerTx(A.id, async (db) =>
      (await db.query('SELECT id FROM qatra.batch_summary WHERE id = $1', [batchOfB])).rows,
    );
    expect(rows).toHaveLength(0);
  });

  it("a producer cannot create a batch in another producer's workshop", async () => {
    await expect(
      withProducerTx(A.id, (db) =>
        db.query(
          `INSERT INTO qatra.distillation_batches (workshop_id, product_type, batch_code, distilled_on, origin)
           VALUES ($1, 'zhar', 'TEST-X', current_date, 'manual')`,
          [B.workshop.id],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('a producer cannot insert a measurement pretending to come from a device', async () => {
    await expect(
      withProducerTx(B.id, (db) =>
        db.query(
          `INSERT INTO qatra.measurements (batch_id, kind, value, unit, source, time_quality)
           VALUES ($1, 'flower_weight', 10, 'kg', 'device_mqtt', 'server_received')`,
          [batchOfB],
        ),
      ),
    ).rejects.toThrow();
  });

  it('credentials and sessions are not readable from a producer context', async () => {
    await expect(
      withProducerTx(A.id, (db) => db.query('SELECT * FROM qatra.access_credentials')),
    ).rejects.toThrow(/permission denied/);
    await expect(withProducerTx(A.id, (db) => db.query('SELECT * FROM qatra.sessions'))).rejects.toThrow(
      /permission denied/,
    );
  });

  it('with no producer set, nothing is visible', async () => {
    const rows = await withSystemTx(async (db) => {
      await db.query('SET LOCAL ROLE qatra_app');
      return (await db.query('SELECT id FROM qatra.workshops')).rows;
    });
    expect(rows).toHaveLength(0);
  });
});
