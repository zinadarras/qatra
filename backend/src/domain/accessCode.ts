import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';

/** Exactly 8 ASCII digits — the code printed on the producer's personal card. */
export const ACCESS_CODE_PATTERN = /^\d{8}$/;

/**
 * Deterministic keyed hash of an access code. Deterministic so the backend
 * can find the producer with an indexed lookup (there is no username);
 * keyed with a server-side pepper so a database dump alone cannot be
 * brute-forced over the 10^8 code space.
 */
export function hashAccessCode(code: string, pepper: string): Buffer {
  return createHmac('sha256', pepper).update(`qatra-access-v1:${code}`).digest();
}

/** Random 8-digit code (leading zeros allowed). */
export function generateAccessCode(): string {
  return randomInt(0, 100_000_000).toString().padStart(8, '0');
}

/** Opaque session token handed to the app; only its SHA-256 is stored. */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}
