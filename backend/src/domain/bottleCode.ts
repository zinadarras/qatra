import { randomBytes, randomInt } from 'node:crypto';

// No 0/O, 1/I/L: readable even when a label is worn.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** Number printed on the label, e.g. `QT-3T36WY` (Fig. 4 shows `ZH-3T36WY`; prefix format is open, A9). */
export function generateBottleCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `QT-${s}`;
}

/** Secret behind the bottle's QR (public page address): 128 random bits, base64url (22 chars). */
export function generatePublicToken(): string {
  return randomBytes(16).toString('base64url');
}

export const PUBLIC_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22,64}$/;

/** Shop order tracking code, e.g. `C-7K3MPX2Q`: the buyer follows her order with it, without an account. */
export function generateTrackingCode(): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `C-${s}`;
}

export const TRACKING_CODE_PATTERN = /^C-[2-9A-HJ-NP-Z]{8}$/;
