/**
 * Cooling-water alert (group C). The workshop sets the threshold; there is no
 * default value, because the project document gives none ("once calibrated").
 */

export const COOLING_ALERT_MIN_C = 1;
export const COOLING_ALERT_MAX_C = 99;

/** True when a reading reached the workshop's threshold. No threshold, no alert. */
export function isTooHot(readingsC: readonly number[], alertC: number | null): boolean {
  if (alertC === null) return false;
  return readingsC.some((c) => c >= alertC);
}

/**
 * What the box receives on its retained `config` topic. Integers on the wire
 * (0.01 °C), like every value the box exchanges; null switches its alert off.
 */
export interface DeviceConfig {
  v: 1;
  cooling_alert_c_centi: number | null;
}

export function deviceConfig(alertC: number | null): DeviceConfig {
  return { v: 1, cooling_alert_c_centi: alertC === null ? null : Math.round(alertC * 100) };
}
