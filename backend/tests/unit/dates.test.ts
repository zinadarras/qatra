import { describe, expect, it } from 'vitest';
import { generateBatchCode } from '../../src/domain/batchCode.js';
import { isValidIsoDate, todayInTunisia } from '../../src/domain/dates.js';

describe('dates and codes', () => {
  it('uses the Tunisian calendar day (UTC+1)', () => {
    expect(todayInTunisia(new Date('2026-12-04T23:30:00Z'))).toBe('2026-12-05');
    expect(todayInTunisia(new Date('2026-12-04T22:59:00Z'))).toBe('2026-12-04');
  });

  it.each([['2026-02-29', false], ['2028-02-29', true], ['2026-13-01', false], ['26-01-01', false], ['2026-04-10', true]])(
    'isValidIsoDate(%s) = %s',
    (s, ok) => expect(isValidIsoDate(s)).toBe(ok),
  );

  it('batch code = YYMMDD-XXXX without ambiguous letters', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateBatchCode('2026-04-10')).toMatch(/^260410-[0-9A-HJKMNP-TV-Z]{4}$/);
    }
  });
});
