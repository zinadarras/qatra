import '../config/loadEnv.js';
import { env } from '../config/env.js';
import { DEV_PRODUCERS, seed, seedDemoBatches } from './devSeed.js';
import { closePool, getPool } from './pool.js';

// Development only: wipe all data rows (schema and reference data stay) and reseed.
if (env().NODE_ENV === 'production') throw new Error('Refusing to reset a production database');
await getPool().query(`TRUNCATE
  qatra.sales, qatra.orders, qatra.market_prices, qatra.sensor_readings, qatra.orchard_sensors,
  qatra.sync_events, qatra.stock_movements, qatra.qr_codes, qatra.bottles, qatra.measurements,
  qatra.distillation_batches, qatra.devices, qatra.sessions, qatra.access_credentials,
  qatra.workshops, qatra.producers CASCADE`);
await seed();
await seedDemoBatches();
await closePool();
for (const p of DEV_PRODUCERS) console.log(`reset — ${p.name}: dev access code ${p.code}`);
