import { randomInt } from 'node:crypto';

// Crockford base32 without I, L, O, U: easy to read aloud and to copy.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * Human-readable batch code: `YYMMDD-XXXX` (distillation date + 4 random
 * chars). The document shows a bottle number (Fig. 4) but no batch code
 * format, so this is a replaceable choice (ARCHITECTURE A9).
 */
export function generateBatchCode(distilledOn: string): string {
  const [y, m, d] = distilledOn.split('-');
  let suffix = '';
  for (let i = 0; i < 4; i++) suffix += ALPHABET[randomInt(ALPHABET.length)];
  return `${y!.slice(2)}${m}${d}-${suffix}`;
}
