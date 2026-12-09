import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Local development convenience: load the repo-root .env if present.
// In containers/production the environment is injected and no file exists.
// Import this module FIRST in every entry point.
const here = path.dirname(fileURLToPath(import.meta.url));
const candidate = path.resolve(here, '../../../.env');
if (process.env.NODE_ENV !== 'production' && existsSync(candidate)) {
  process.loadEnvFile(candidate);
}
