import '../config/loadEnv.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { migrate } from './migrator.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// Repo layout: backend/src/db → ../../../supabase/migrations (dist/db in containers: same depth)
const dir = process.env.MIGRATIONS_DIR ?? path.resolve(here, '../../../supabase/migrations');

const applied = await migrate(env().DATABASE_URL, dir);
console.log(applied.length ? `${applied.length} migration(s) applied` : 'database up to date');
