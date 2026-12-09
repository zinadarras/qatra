import type { Db } from './pool.js';
import { getPool } from './pool.js';

/**
 * Run `fn` in a transaction as the table owner ("system" context).
 * RLS is NOT applied: use only for access-code lookup, session checks,
 * device ingestion (device → workshop resolution) and migrations.
 */
export async function withSystemTx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Run `fn` in a transaction scoped to one producer. Switches to the
 * restricted `qatra_app` role and sets `qatra.producer_id`, so Row Level
 * Security policies filter every row. Both settings are LOCAL: they end with
 * the transaction and never leak to the next user of the pooled connection.
 */
export async function withProducerTx<T>(producerId: string, fn: (db: Db) => Promise<T>): Promise<T> {
  return withSystemTx(async (db) => {
    await db.query('SET LOCAL ROLE qatra_app');
    await db.query("SELECT set_config('qatra.producer_id', $1, true)", [producerId]);
    return fn(db);
  });
}
