import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEV_PRODUCERS, DEV_SIM_DEVICE } from '../../src/db/devSeed.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { AdminError, adminService as admin, setOperator } from '../../src/modules/admin/admin.service.js';
import { api, login } from '../support/api.js';
import { resetData } from '../support/db.js';

const [A, B] = DEV_PRODUCERS;

describe('Admin CLI service', () => {
  beforeEach(async () => {
    await resetData();
    await getPool().query('TRUNCATE qatra.admin_events');
    setOperator('tester');
  });
  afterEach(async () => {
    await getPool().query('UPDATE qatra.product_types SET ratio_min = NULL, ratio_max = NULL');
  });
  afterAll(closePool);

  it('adds a producer with her workshop and a working code; only a hash is stored', async () => {
    const r = await admin.addProducer({ name: 'Salha', workshop: 'Dar Salha', locality: 'Menzel Bouzelfa' });
    expect(r.code).toMatch(/^\d{8}$/);
    const token = await login(r.code);
    const me = await api().get('/api/v1/me').set('Authorization', `Bearer ${token}`);
    expect(me.body.workshops[0]).toMatchObject({ name: 'Dar Salha', public_locality: 'Menzel Bouzelfa' });
    const stored = await getPool().query('SELECT secret_hmac FROM qatra.access_credentials WHERE producer_id = $1', [r.producerId]);
    expect(stored.rows[0].secret_hmac.toString()).not.toContain(r.code);

    const listed = (await admin.listProducers()).find((p) => p.id === r.producerId)!;
    expect(listed).toMatchObject({ display_name: 'Salha', status: 'active', has_code: true, boxes: 0 });
  });

  it('a new code replaces the old one and ends her open sessions', async () => {
    const token = await login(A.code);
    const r = await admin.newCode('fatma');
    expect(r).toMatchObject({ name: 'Fatma', sessionsEnded: 1 });
    expect((await api().get('/api/v1/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
    expect((await api().post('/api/v1/access').send({ code: A.code })).status).toBe(401);
    expect((await api().post('/api/v1/access').send({ code: r.code })).status).toBe(200);
  });

  it('suspending stops her code and sessions without deleting anything; activating restores the code', async () => {
    const token = await login(B.code);
    expect(await admin.setStatus(B.id, 'suspended')).toMatchObject({ sessionsEnded: 1 });
    expect((await api().get('/api/v1/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
    expect((await api().post('/api/v1/access').send({ code: B.code })).status).toBe(401);
    await admin.setStatus(B.id, 'active');
    expect((await api().post('/api/v1/access').send({ code: B.code })).status).toBe(200);
  });

  it('finds producers by id, id prefix or exact name, and refuses ambiguity', async () => {
    await admin.addProducer({ name: 'Fatma', workshop: 'Dar Fatma 2' }); // a second Fatma
    await expect(admin.newCode('Fatma')).rejects.toThrow(/matches 2 producers/);
    await expect(admin.newCode('nobody')).rejects.toThrow(AdminError);
    await expect(admin.newCode('0000')).rejects.toThrow(/No producer/); // prefix too short
    expect((await admin.newCode(A.id)).name).toBe('Fatma');
  });

  it('edits the workshop name and public locality', async () => {
    await admin.updateWorkshop('Mounira', { locality: 'Béni Khiar' });
    await admin.updateWorkshop('Mounira', { name: 'Dar Mounira 2', locality: null });
    const w = await getPool().query('SELECT name, public_locality FROM qatra.workshops WHERE id = $1', [B.workshop.id]);
    expect(w.rows[0]).toEqual({ name: 'Dar Mounira 2', public_locality: null });
    await expect(admin.updateWorkshop('Mounira', {})).rejects.toThrow(/Nothing to change/);
  });

  it('registers a box with its own login, installs and removes it', async () => {
    const box = await admin.addDevice({ hardwareId: 'ESP32-AA:BB', label: 'Box 2', producer: 'Mounira' });
    expect(box.mqttUsername).toMatch(/^box-[0-9a-z]{6}$/);
    expect(box.password.length).toBeGreaterThanOrEqual(24);
    expect(box.workshopId).toBe(B.workshop.id);
    await expect(admin.addDevice({ hardwareId: 'ESP32-AA:BB' })).rejects.toThrow(/already registered/);

    await admin.assignDevice(box.mqttUsername, 'Fatma');
    let d = (await admin.listDevices()).find((x) => x.id === box.id)!;
    expect(d).toMatchObject({ producer: 'Fatma', label: 'Box 2', online: false });
    await admin.assignDevice('ESP32-AA:BB', null);
    d = (await admin.listDevices()).find((x) => x.id === box.id)!;
    expect(d.producer).toBeNull();
    expect((await admin.listDevices()).map((x) => x.mqtt_username)).toContain(DEV_SIM_DEVICE.username);
  });

  it("sets and removes the product's ratio range, with checks", async () => {
    await admin.setRatioLimit('zhar', 'max', 1.5);
    await admin.setRatioLimit('zhar', 'min', 0.8);
    expect((await admin.listProducts()).find((p) => p.code === 'zhar')).toMatchObject({ ratio_min: '0.8000', ratio_max: '1.5000' });
    await expect(admin.setRatioLimit('mint', 'max', 1)).rejects.toThrow(/one of/);
    await expect(admin.setRatioLimit('zhar', 'max', 0)).rejects.toThrow(/above 0/);
    await expect(admin.setRatioLimit('zhar', 'max', 1.23456)).rejects.toThrow(/4 decimals/);
    await expect(admin.setRatioLimit('zhar', 'max', 0.7)).rejects.toThrow(/above the minimum/);
    await expect(admin.setRatioLimit('zhar', 'min', 1.6)).rejects.toThrow(/below the maximum/);
    await admin.setRatioLimit('zhar', 'max', null);
    await admin.setRatioLimit('zhar', 'min', null);
    expect((await admin.listProducts()).find((p) => p.code === 'zhar')).toMatchObject({ ratio_min: null, ratio_max: null });
  });

  it('records every change, by whom, never a code or a password', async () => {
    const p = await admin.addProducer({ name: 'Salha' });
    const c = await admin.newCode('Salha');
    const box = await admin.addDevice({ hardwareId: 'X1', producer: 'Salha' });
    await admin.setRatioLimit('ward', 'max', 1.2);
    const events = await admin.events();
    expect(events.map((e) => e.action)).toEqual(['product.ratio_max', 'device.add', 'producer.new_code', 'producer.add']);
    expect(events.every((e) => e.operator === 'tester')).toBe(true);
    const all = JSON.stringify(events);
    for (const secret of [p.code, c.code, box.password]) expect(all).not.toContain(secret);
    expect(events[0]!.details).toEqual({ product: 'ward', from: null, to: 1.2 });
  });

  it('producers cannot read the admin history', async () => {
    await admin.setRatioLimit('ward', 'max', 1.2);
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE qatra_app');
      await expect(client.query('SELECT * FROM qatra.admin_events')).rejects.toThrow(/permission denied/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
