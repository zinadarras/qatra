import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { DEV_PRODUCERS } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;

describe('Producer access (8-digit code / QR card)', () => {
  beforeEach(resetData);
  afterAll(closePool);

  it('enters her workshop with a valid code', async () => {
    const res = await api().post('/api/v1/access').send({ code: A.code });
    expect(res.status).toBe(200);
    expect(res.body.session_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(res.body.expires_at).getTime()).toBeGreaterThan(Date.now());
    expect(res.body.producer).toMatchObject({ id: A.id, display_name: A.name });
    expect(res.body.workshops).toEqual([
      { id: A.workshop.id, name: A.workshop.name, public_locality: A.workshop.locality },
    ]);
  });

  it('rejects a wrong code with a generic error', async () => {
    const res = await api().post('/api/v1/access').send({ code: '00000000' });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: 'ACCESS_DENIED', voice_key: 'err_wrong_code' });
  });

  it.each([['1234567'], ['123456789'], ['abcdefgh'], [12345678], ['']])(
    'rejects malformed code %j with 400',
    async (code) => {
      const res = await api().post('/api/v1/access').send({ code });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    },
  );

  it('stores neither the code nor the session token in clear', async () => {
    const token = await login(A.code);
    const creds = await getPool().query("SELECT encode(secret_hmac, 'escape') AS s FROM qatra.access_credentials");
    expect(creds.rows.some((r) => String(r.s).includes(A.code))).toBe(false);
    const sessions = await getPool().query('SELECT token_hash FROM qatra.sessions');
    expect(sessions.rows.some((r) => (r.token_hash as Buffer).toString('base64url') === token)).toBe(false);
  });

  it('rejects a revoked code', async () => {
    await getPool().query('UPDATE qatra.access_credentials SET revoked_at = now() WHERE producer_id = $1', [A.id]);
    const res = await api().post('/api/v1/access').send({ code: A.code });
    expect(res.status).toBe(401);
  });

  it('rejects a suspended producer, including her existing sessions', async () => {
    const token = await login(A.code);
    await getPool().query("UPDATE qatra.producers SET status = 'suspended' WHERE id = $1", [A.id]);
    expect((await api().post('/api/v1/access').send({ code: A.code })).status).toBe(401);
    expect((await api().get('/api/v1/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  it('rate-limits repeated failed attempts from one client', async () => {
    const app = createApp(); // one app = one limiter (default 5 failures per window)
    for (let i = 0; i < 5; i++) {
      expect((await request(app).post('/api/v1/access').send({ code: '00000000' })).status).toBe(401);
    }
    const blocked = await request(app).post('/api/v1/access').send({ code: A.code });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.voice_key).toBe('err_wait_and_retry');
  });

  it('does not count successful entries toward the limit', async () => {
    const app = createApp();
    for (let i = 0; i < 7; i++) {
      expect((await request(app).post('/api/v1/access').send({ code: A.code })).status).toBe(200);
    }
  });

  it('requires a session for private endpoints', async () => {
    expect((await api().get('/api/v1/me')).status).toBe(401);
    expect((await api().get('/api/v1/me').set('Authorization', 'Bearer not-a-real-token-xxxxxxxxxx')).status).toBe(401);
  });

  it('returns only her own data on /me and /workshops/current', async () => {
    const tokenB = await login(B.code);
    const me = await api().get('/api/v1/me').set('Authorization', `Bearer ${tokenB}`);
    expect(me.body.producer.id).toBe(B.id);
    expect(me.body.workshops.map((w: { id: string }) => w.id)).toEqual([B.workshop.id]);
    const ws = await api().get('/api/v1/workshops/current').set('Authorization', `Bearer ${tokenB}`);
    expect(ws.body.id).toBe(B.workshop.id);
    expect(ws.body.product_types.map((p: { code: string }) => p.code)).toEqual(['zhar', 'ward', 'atarchia']);
  });

  it('logout revokes the session', async () => {
    const token = await login(A.code);
    expect((await api().post('/api/v1/access/logout').set('Authorization', `Bearer ${token}`)).status).toBe(204);
    expect((await api().get('/api/v1/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  it('expired sessions are refused', async () => {
    const token = await login(A.code);
    await getPool().query(
      "UPDATE qatra.sessions SET created_at = now() - interval '40 days', expires_at = now() - interval '1 second'",
    );
    expect((await api().get('/api/v1/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });
});
