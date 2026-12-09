import { describe, expect, it } from 'vitest';
import { isRecent, needsWater, orchardConfig, WATERING_INTERVAL_HOURS } from '../../src/domain/orchard.js';
import { Envelope } from '../../src/modules/ingestion/envelope.js';

describe('orchard rules (§2.6)', () => {
  it('recommends water only above a threshold that was set (raw rises as the soil dries)', () => {
    expect(needsWater(2601, 2600)).toBe(true);
    expect(needsWater(2600, 2600)).toBe(false); // "falls below" the threshold: strictly
    expect(needsWater(1500, 2600)).toBe(false);
    expect(needsWater(4000, null)).toBe(false); // no threshold, no recommendation
    expect(needsWater(null, 2600)).toBe(false); // no soil reading
  });

  it('a reading older than 12 hours recommends nothing now', () => {
    const now = new Date('2026-06-01T12:00:00Z');
    expect(WATERING_INTERVAL_HOURS).toBe(12);
    expect(isRecent(new Date('2026-06-01T00:00:00Z'), now)).toBe(true);
    expect(isRecent(new Date('2026-05-31T23:59:59Z'), now)).toBe(false);
    expect(isRecent(null, now)).toBe(true); // no clock: just received
  });

  it('sends the threshold to the sensor as is, null when not set', () => {
    expect(orchardConfig(2600)).toEqual({ v: 1, moisture_threshold_raw: 2600 });
    expect(orchardConfig(null)).toEqual({ v: 1, moisture_threshold_raw: null });
  });
});

describe('orchard reading envelope', () => {
  const base = { v: 1, msg_id: '3-1', ts: 1_780_000_000, clock: 'ntp', type: 'reading' };

  it('accepts any part of a reading, integers on the wire', () => {
    expect(Envelope.safeParse({ ...base, soil_moisture_raw: 2400, air_temp_c_centi: 2150, air_humidity_pct_centi: 6120 }).success).toBe(true);
    expect(Envelope.safeParse({ ...base, soil_moisture_raw: 2400 }).success).toBe(true); // DHT22 failed
    expect(Envelope.safeParse({ ...base, air_temp_c_centi: 2150 }).success).toBe(true);
  });

  it('refuses an empty reading and out-of-range values', () => {
    for (const bad of [
      {},
      { soil_moisture_raw: 4096 },
      { soil_moisture_raw: -1 },
      { soil_moisture_raw: 12.5 },
      { air_temp_c_centi: 9000 },
      { air_humidity_pct_centi: 10001 },
    ]) {
      expect(Envelope.safeParse({ ...base, ...bad }).success).toBe(false);
    }
  });
});
