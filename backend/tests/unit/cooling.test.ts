import { describe, expect, it } from 'vitest';
import { deviceConfig, isTooHot } from '../../src/domain/cooling.js';

describe('cooling-water alert rule', () => {
  it('needs a threshold, then fires when a reading reaches it', () => {
    expect(isTooHot([90], null)).toBe(false);
    expect(isTooHot([44.9, 45], 45)).toBe(true);
    expect(isTooHot([44.9], 45)).toBe(false);
    expect(isTooHot([], 45)).toBe(false);
  });

  it('sends integers in 0.01 °C to the box, null for no alert', () => {
    expect(deviceConfig(45.5)).toEqual({ v: 1, cooling_alert_c_centi: 4550 });
    expect(deviceConfig(null)).toEqual({ v: 1, cooling_alert_c_centi: null });
  });
});
