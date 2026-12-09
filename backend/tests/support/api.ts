import request from 'supertest';
import { createApp } from '../../src/app.js';

/** A fresh app per call: fresh in-memory rate limiter too. */
export function api() {
  return request(createApp());
}

export async function login(code: string, app = createApp()): Promise<string> {
  const res = await request(app).post('/api/v1/access').send({ code });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.session_token as string;
}
