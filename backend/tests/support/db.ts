import { seed } from '../../src/db/devSeed.js';
import { getPool } from '../../src/db/pool.js';

/** Empty every data table (keeps reference data such as product_types). */
export async function truncateAll(): Promise<void> {
  await getPool().query(`TRUNCATE
    qatra.souk_day_bottles, qatra.souk_days, qatra.sales, qatra.orders, qatra.shop_offers, qatra.market_prices, qatra.sensor_readings, qatra.orchard_sensors,
    qatra.sync_events, qatra.stock_movements, qatra.qr_codes, qatra.bottles, qatra.measurements,
    qatra.distillation_batches, qatra.devices, qatra.sessions, qatra.access_credentials,
    qatra.workshops, qatra.producers,
    research.producer_interviews, research.buyer_interviews CASCADE`);
  await getPool().query('DELETE FROM qatra.market_events WHERE survey_key IS NOT NULL');
}

export async function resetData(): Promise<void> {
  await truncateAll();
  await seed();
}
