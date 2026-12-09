/**
 * Orchard sensor (§2.6): recommend watering when the soil moisture falls
 * below the sensor's threshold, at most once every 12 hours.
 *
 * The document's sensor is capacitive, read by the ESP32's 12-bit ADC: the
 * raw value RISES as the soil dries. So "moisture below the threshold" is
 * "raw above the threshold". The threshold is in that raw scale, set per
 * sensor from its own readings in that soil; there is no default.
 */
export const SOIL_RAW_MAX = 4095;

/** §2.6: "at most once every 12 hours". */
export const WATERING_INTERVAL_HOURS = 12;

/** True when this soil reading calls for water. No threshold, no recommendation. */
export function needsWater(soilRaw: number | null, threshold: number | null): boolean {
  if (soilRaw === null || threshold === null) return false;
  return soilRaw > threshold;
}

/**
 * A reading older than the 12-hour window (sent late, from the sensor's
 * memory) says nothing about watering now: it is kept, but recommends nothing.
 */
export function isRecent(measuredAt: Date | null, now = new Date()): boolean {
  if (measuredAt === null) return true; // no clock: it was just received
  return now.getTime() - measuredAt.getTime() <= WATERING_INTERVAL_HOURS * 3600_000;
}

/** The sensor's retained `config`, read at each wake (ARCHITECTURE R7). Null: no threshold yet. */
export interface OrchardConfig {
  v: 1;
  moisture_threshold_raw: number | null;
}

export function orchardConfig(threshold: number | null): OrchardConfig {
  return { v: 1, moisture_threshold_raw: threshold };
}
