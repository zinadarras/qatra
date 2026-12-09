import '../config/loadEnv.js';
import { DEV_PRODUCERS, seed, seedDemoBatches, seedDemoOrchard } from './devSeed.js';
import { closePool } from './pool.js';

await seed();
await seedDemoBatches();
await seedDemoOrchard();
await closePool();
for (const p of DEV_PRODUCERS) console.log(`seeded ${p.name} — dev access code ${p.code}`);
