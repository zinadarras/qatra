import type { Db } from '../../db/pool.js';

export interface ActiveCredential {
  credentialId: string;
  producerId: string;
  producerStatus: 'active' | 'suspended';
}

export interface SessionRow {
  sessionId: string;
  producerId: string;
  expiresAt: Date;
  lastSeenAt: Date;
}

export const accessRepository = {
  async findActiveCredential(db: Db, secretHmac: Buffer): Promise<ActiveCredential | null> {
    const r = await db.query(
      `SELECT c.id AS "credentialId", c.producer_id AS "producerId", p.status AS "producerStatus"
         FROM qatra.access_credentials c
         JOIN qatra.producers p ON p.id = c.producer_id
        WHERE c.secret_hmac = $1 AND c.revoked_at IS NULL`,
      [secretHmac],
    );
    return (r.rows[0] as ActiveCredential | undefined) ?? null;
  },

  async markCredentialUsed(db: Db, credentialId: string): Promise<void> {
    await db.query('UPDATE qatra.access_credentials SET last_used_at = now() WHERE id = $1', [credentialId]);
  },

  async createSession(db: Db, producerId: string, tokenHash: Buffer, ttlDays: number): Promise<SessionRow> {
    const r = await db.query(
      `INSERT INTO qatra.sessions (producer_id, token_hash, expires_at)
       VALUES ($1, $2, now() + make_interval(days => $3))
       RETURNING id AS "sessionId", producer_id AS "producerId", expires_at AS "expiresAt", last_seen_at AS "lastSeenAt"`,
      [producerId, tokenHash, ttlDays],
    );
    return r.rows[0] as SessionRow;
  },

  /** Valid = not revoked, not expired, producer still active. */
  async findValidSession(db: Db, tokenHash: Buffer): Promise<SessionRow | null> {
    const r = await db.query(
      `SELECT s.id AS "sessionId", s.producer_id AS "producerId", s.expires_at AS "expiresAt", s.last_seen_at AS "lastSeenAt"
         FROM qatra.sessions s
         JOIN qatra.producers p ON p.id = s.producer_id
        WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND p.status = 'active'`,
      [tokenHash],
    );
    return (r.rows[0] as SessionRow | undefined) ?? null;
  },

  /** Sliding expiry: extend the session from now. */
  async extendSession(db: Db, sessionId: string, ttlDays: number): Promise<void> {
    await db.query(
      `UPDATE qatra.sessions SET last_seen_at = now(), expires_at = now() + make_interval(days => $2) WHERE id = $1`,
      [sessionId, ttlDays],
    );
  },

  async revokeSession(db: Db, sessionId: string): Promise<void> {
    await db.query('UPDATE qatra.sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [sessionId]);
  },
};
