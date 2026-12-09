import pg from 'pg';
import { env } from '../config/env.js';

// Return NUMERIC columns as strings (default) — converted explicitly in
// repositories so no precision is silently lost. BIGINT counts → number.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number.parseInt(v, 10));
// DATE stays a 'YYYY-MM-DD' string: a calendar day, not an instant (avoids timezone shifts).
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

let pool: pg.Pool | undefined;

export function getPool(): pg.Pool {
  if (!pool) {
    pool = new pg.Pool({ connectionString: env().DATABASE_URL, max: 10 });
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}

export type Db = pg.PoolClient;
