import { env } from '../../config/env.js';
import { withSystemTx } from '../../db/tx.js';
import { generateSessionToken, hashAccessCode, hashSessionToken } from '../../domain/accessCode.js';
import type { AuthContext } from '../../shared/authContext.js';
import { Errors } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { accessRepository as repo } from './access.repository.js';

/** Don't write last_seen/expiry on every request — at most once per hour. */
const SLIDE_EVERY_MS = 60 * 60 * 1000;

export const accessService = {
  /**
   * Exchange the 8-digit code for a session. The same generic error is
   * returned for unknown, revoked or suspended codes (no oracle).
   * Runs in system context: before login there is no producer to scope RLS to.
   */
  async enterWorkshop(code: string): Promise<{ sessionToken: string; expiresAt: Date; producerId: string }> {
    const { ACCESS_CODE_PEPPER, SESSION_TTL_DAYS } = env();
    return withSystemTx(async (db) => {
      const cred = await repo.findActiveCredential(db, hashAccessCode(code, ACCESS_CODE_PEPPER));
      if (!cred || cred.producerStatus !== 'active') {
        logger.warn('access denied: unknown, revoked or suspended code');
        throw Errors.accessDenied();
      }
      await repo.markCredentialUsed(db, cred.credentialId);
      const sessionToken = generateSessionToken();
      const session = await repo.createSession(db, cred.producerId, hashSessionToken(sessionToken), SESSION_TTL_DAYS);
      return { sessionToken, expiresAt: session.expiresAt, producerId: cred.producerId };
    });
  },

  /** Resolve a bearer token to the producer it belongs to, or null. */
  async authenticate(sessionToken: string): Promise<AuthContext | null> {
    return withSystemTx(async (db) => {
      const s = await repo.findValidSession(db, hashSessionToken(sessionToken));
      if (!s) return null;
      if (Date.now() - s.lastSeenAt.getTime() > SLIDE_EVERY_MS) {
        await repo.extendSession(db, s.sessionId, env().SESSION_TTL_DAYS);
      }
      return { producerId: s.producerId, sessionId: s.sessionId };
    });
  },

  async logout(auth: AuthContext): Promise<void> {
    await withSystemTx((db) => repo.revokeSession(db, auth.sessionId));
  },
};
