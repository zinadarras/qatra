import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

/**
 * Minimal forward-only migration runner over supabase/migrations/*.sql
 * (Supabase CLI layout, so `supabase db push` can apply the same files to a
 * hosted project). Each file runs in its own transaction; applied versions
 * are recorded in qatra_meta.schema_migrations.
 */
export async function migrate(databaseUrl: string, migrationsDir: string, log = console.log): Promise<string[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  const applied: string[] = [];
  try {
    await client.query('CREATE SCHEMA IF NOT EXISTS qatra_meta');
    await client.query(`CREATE TABLE IF NOT EXISTS qatra_meta.schema_migrations (
      version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    // Serialise concurrent runners (e.g. two containers starting at once).
    await client.query("SELECT pg_advisory_lock(hashtext('qatra_migrations'))");

    const done = new Set(
      (await client.query<{ version: string }>('SELECT version FROM qatra_meta.schema_migrations')).rows.map(
        (r) => r.version,
      ),
    );
    const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const version = file.replace(/\.sql$/, '');
      if (done.has(version)) continue;
      const sql = await readFile(path.join(migrationsDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO qatra_meta.schema_migrations(version) VALUES ($1)', [version]);
        await client.query('COMMIT');
        applied.push(version);
        log(`applied ${version}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext('qatra_migrations'))").catch(() => undefined);
    await client.end();
  }
  return applied;
}

