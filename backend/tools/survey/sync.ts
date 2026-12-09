import '../../src/config/loadEnv.js';
import { readFileSync } from 'node:fs';
import { closePool } from '../../src/db/pool.js';
import { fetchSubmissions, KoboError } from '../../src/modules/survey/kobo.client.js';
import type { Submission } from '../../src/modules/survey/survey.parse.js';
import { surveyService, type ImportResult } from '../../src/modules/survey/survey.service.js';

/**
 * Field survey sync (§2.1): copies the answers of the two KoboToolbox forms
 * into the database (schema `research`), then refreshes the souks the survey
 * adds to the selling calendar. The database mirrors Kobo: corrected answers
 * are updated, deleted ones deleted, interviews without consent never kept.
 *
 *   npm run survey:sync                       pull both forms from Kobo once
 *   npm run survey:sync -- --every 30         pull every 30 minutes (Ctrl+C to stop)
 *   npm run survey:sync -- --producers a.json --buyers b.json
 *                                             import saved API exports instead (offline test)
 *
 * Settings, in .env (typed by you, never committed):
 *   KOBO_SERVER            https://kf.kobotoolbox.org (or https://eu.kobotoolbox.org)
 *   KOBO_TOKEN             Kobo → Account settings → Security → API key
 *   KOBO_ASSET_PRODUCERS   form id, from the project address …/#/forms/<id>/summary
 *   KOBO_ASSET_BUYERS      same, for the buyers' form
 */
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const every = opt('every') ? Number(opt('every')) : null;
const files = { producers: opt('producers'), buyers: opt('buyers') };
const fromFiles = !!(files.producers || files.buyers);

function readExport(path: string): Submission[] {
  const data = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  const list = Array.isArray(data) ? data : (data as { results?: unknown }).results;
  if (!Array.isArray(list)) throw new KoboError(`${path}: expected a list of submissions or {"results": [...]}`);
  return list as Submission[];
}

async function submissions(form: 'producers' | 'buyers'): Promise<Submission[] | null> {
  if (fromFiles) return files[form] ? readExport(files[form]!) : null;
  const token = process.env.KOBO_TOKEN;
  const asset = process.env[form === 'producers' ? 'KOBO_ASSET_PRODUCERS' : 'KOBO_ASSET_BUYERS'];
  if (!token || !asset) {
    console.warn(`${form}: KOBO_TOKEN or ${form === 'producers' ? 'KOBO_ASSET_PRODUCERS' : 'KOBO_ASSET_BUYERS'} not set, form skipped`);
    return null;
  }
  return fetchSubmissions(process.env.KOBO_SERVER || 'https://kf.kobotoolbox.org', token, asset);
}

const line = (form: string, r: ImportResult) =>
  `${form}: ${r.received} received, ${r.created} new, ${r.updated} updated, ${r.deleted} deleted` +
  (r.skipped ? `, ${r.skipped} skipped (no consent or no id)` : '');

async function once(): Promise<void> {
  // Each form is fetched completely before anything is written: a failed
  // download never deletes interviews from the mirror.
  const producers = await submissions('producers');
  const buyers = await submissions('buyers');
  if (producers) console.log(line('producers', await surveyService.importProducers(producers)));
  if (buyers) console.log(line('buyers', await surveyService.importBuyers(buyers)));
  if (producers) {
    const c = await surveyService.refreshCalendar();
    console.log(`calendar: ${c.souks} souk day(s) from the survey (${c.added} added, ${c.removed} removed)`);
  }
}

try {
  await once();
  if (every !== null && !fromFiles) {
    console.log(`next sync in ${every} min (Ctrl+C to stop)`);
    setInterval(() => void once().catch((e) => console.error(`sync failed: ${(e as Error).message}`)), every * 60_000);
  } else {
    await closePool();
  }
} catch (e) {
  console.error(e instanceof KoboError ? e.message : `sync failed: ${(e as Error).message}`);
  await closePool();
  process.exit(1);
}
