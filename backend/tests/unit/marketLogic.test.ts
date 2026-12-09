import { describe, expect, it } from 'vitest';
import {
  buildCalendar,
  marketKey,
  median,
  perLitre,
  sellOrKeepAdvice,
  type MarketEvent,
} from '../../src/modules/market/market.logic.js';

const ev = (o: Partial<MarketEvent>): MarketEvent => ({
  name_ar: 'x', name_fr: 'x', name_en: 'x', kind: 'peak', place: null, weekday: null,
  starts_on: null, ends_on: null, note: null, to_confirm: true, ...o,
});
const ramadan = ev({ name_en: 'Ramadan', starts_on: '2027-02-07', ends_on: '2027-03-08' });

describe('sell or keep advice', () => {
  it('during a demand peak: sell now', () => {
    expect(sellOrKeepAdvice([ramadan], '2027-02-20', null)).toMatchObject({ kind: 'sell_now', reason: 'peak_now' });
  });

  it('a peak within 45 days: keep some, with the number of days', () => {
    expect(sellOrKeepAdvice([ramadan], '2027-01-01', null)).toMatchObject({ kind: 'keep_some', reason: 'peak_soon', days: 37 });
  });

  it('a peak further away does not count; search trends then decide', () => {
    const index = { '12': 0.7, '1': 1.4 };
    expect(sellOrKeepAdvice([ramadan], '2026-12-05', index)).toMatchObject({ kind: 'keep_some', reason: 'searched_next_month', month: 1 });
    expect(sellOrKeepAdvice([ramadan], '2026-12-05', { '12': 1.5 })).toMatchObject({ kind: 'sell_now', reason: 'searched_now', month: 12 });
  });

  it('nothing special: sell at her own pace', () => {
    expect(sellOrKeepAdvice([ramadan], '2026-12-05', { '12': 0.7, '1': 0.8 })).toEqual({ kind: 'any_time', reason: 'no_peak' });
    expect(sellOrKeepAdvice([], '2026-12-05', null)).toEqual({ kind: 'any_time', reason: 'no_peak' });
  });
});

describe('selling calendar', () => {
  it('weekly souks get their next date; past and far events are left out; undated last', () => {
    const cal = buildCalendar(
      [
        ev({ name_en: 'undated', kind: 'festival' }),
        ev({ name_en: 'far', starts_on: '2027-09-01' }),
        ev({ name_en: 'past', starts_on: '2026-01-01', ends_on: '2026-01-02' }),
        ramadan,
        ev({ name_en: 'monday souk', kind: 'souk', weekday: 1 }),
      ],
      '2026-12-05', // a Saturday
      120,
    );
    expect(cal.map((c) => [c.name_en, c.date])).toEqual([
      ['monday souk', '2026-12-07'],
      ['Ramadan', '2027-02-07'],
      ['undated', null],
    ]);
  });

  it('an event under way shows today', () => {
    expect(buildCalendar([ramadan], '2027-02-20')[0]!.date).toBe('2027-02-20');
  });
});

describe('price helpers', () => {
  it('per litre, median and market names', () => {
    expect(perLitre(12_000, 500)).toBe(24_000);
    expect(perLitre(5_500, 250)).toBe(22_000);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2])).toBe(2);
    expect(marketKey('  Souk   Nabeul ')).toBe(marketKey('souk nabeul'));
  });
});
