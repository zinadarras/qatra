import { randomBytes, randomInt } from 'node:crypto';
import { env } from '../../config/env.js';
import type { Db } from '../../db/pool.js';
import { withSystemTx } from '../../db/tx.js';
import { generateAccessCode, hashAccessCode } from '../../domain/accessCode.js';
import { SOIL_RAW_MAX } from '../../domain/orchard.js';
import { PRODUCT_TYPES, type ProductType } from '../../domain/productTypes.js';

/**
 * Administration (group C), used by the `npm run admin` CLI. Runs in the
 * system context (no producer). Every change is recorded in
 * `qatra.admin_events`, without codes or passwords.
 */

export class AdminError extends Error {}

const MAX_CODE_ATTEMPTS = 5;

let operator: string | null = null;
/** Who runs the CLI (recorded with each change). */
export function setOperator(name: string | null): void {
  operator = name?.slice(0, 80) ?? null;
}

async function audit(db: Db, action: string, targetId: string | null, details: object = {}): Promise<void> {
  await db.query('INSERT INTO qatra.admin_events (action, target_id, details, operator) VALUES ($1, $2, $3, $4)', [
    action,
    targetId,
    JSON.stringify(details),
    operator,
  ]);
}

function text(value: string | undefined, what: string, max = 80): string {
  const v = value?.trim();
  if (!v) throw new AdminError(`${what} is required`);
  if (v.length > max) throw new AdminError(`${what} is longer than ${max} characters`);
  return v;
}

// ---------------------------------------------------------------- producers

export interface ProducerRow {
  id: string;
  display_name: string;
  status: 'active' | 'suspended';
  workshop_id: string | null;
  workshop_name: string | null;
  public_locality: string | null;
  has_code: boolean;
  last_login: Date | null;
  boxes: number;
  created_at: Date;
}

/** A producer by id, id prefix (8+ characters) or exact name (any case). Ambiguity is an error. */
async function findProducer(db: Db, ref: string): Promise<{ id: string; display_name: string }> {
  const r = ref.trim();
  const rows = (
    await db.query<{ id: string; display_name: string }>(
      `SELECT id, display_name FROM qatra.producers
        WHERE id::text = lower($1) OR (length($1) >= 8 AND id::text LIKE lower($1) || '%')
           OR lower(display_name) = lower($1)
        ORDER BY created_at`,
      [r],
    )
  ).rows;
  if (rows.length === 0) throw new AdminError(`No producer matches "${r}"`);
  if (rows.length > 1) {
    throw new AdminError(`"${r}" matches ${rows.length} producers: ${rows.map((p) => `${p.display_name} (${p.id})`).join(', ')}. Use the id.`);
  }
  return rows[0]!;
}

/** Her (first) workshop: Phase 1 has one workshop per producer. */
async function workshopOf(db: Db, producerId: string): Promise<string> {
  const r = await db.query<{ id: string }>('SELECT id FROM qatra.workshops WHERE producer_id = $1 ORDER BY created_at, id LIMIT 1', [producerId]);
  if (!r.rows[0]) throw new AdminError('This producer has no workshop');
  return r.rows[0].id;
}

/** New active code for her; the old one stops working. Returns the code (to print on her card). */
async function issueCode(db: Db, producerId: string): Promise<string> {
  await db.query('UPDATE qatra.access_credentials SET revoked_at = now() WHERE producer_id = $1 AND revoked_at IS NULL', [producerId]);
  const pepper = env().ACCESS_CODE_PEPPER;
  for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
    const code = generateAccessCode();
    const r = await db.query(
      `INSERT INTO qatra.access_credentials (producer_id, secret_hmac)
       SELECT $1, $2 WHERE NOT EXISTS (
         SELECT 1 FROM qatra.access_credentials WHERE secret_hmac = $2 AND revoked_at IS NULL)`,
      [producerId, hashAccessCode(code, pepper)],
    );
    if ((r.rowCount ?? 0) > 0) return code;
  }
  throw new AdminError('Could not find a free access code, try again');
}

async function endSessions(db: Db, producerId: string): Promise<number> {
  const r = await db.query('UPDATE qatra.sessions SET revoked_at = now() WHERE producer_id = $1 AND revoked_at IS NULL', [producerId]);
  return r.rowCount ?? 0;
}

// ------------------------------------------------------------------ devices

export interface DeviceRow {
  id: string;
  kind: 'still_box' | 'orchard_sensor';
  hardware_id: string;
  mqtt_username: string;
  label: string | null;
  online: boolean;
  last_seen_at: Date | null;
  producer: string | null;
  workshop_name: string | null;
}

async function findDevice(db: Db, ref: string): Promise<{ id: string; mqtt_username: string }> {
  const r = ref.trim();
  const rows = (
    await db.query<{ id: string; mqtt_username: string }>(
      `SELECT id, mqtt_username FROM qatra.devices
        WHERE id::text = lower($1) OR (length($1) >= 8 AND id::text LIKE lower($1) || '%')
           OR mqtt_username = $1 OR hardware_id = $1`,
      [r],
    )
  ).rows;
  if (rows.length === 0) throw new AdminError(`No device matches "${r}"`);
  if (rows.length > 1) throw new AdminError(`"${r}" matches ${rows.length} devices. Use the id.`);
  return rows[0]!;
}

const BOX_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
export type DeviceKind = 'still_box' | 'orchard_sensor';
function newBoxUsername(kind: DeviceKind = 'still_box'): string {
  let s = kind === 'still_box' ? 'box-' : 'sensor-';
  for (let i = 0; i < 6; i++) s += BOX_ALPHABET[randomInt(BOX_ALPHABET.length)];
  return s;
}

// ------------------------------------------------------------------- service

export const adminService = {
  /** New producer with her workshop and access code. The code is returned once, for her card. */
  async addProducer(input: { name?: string; workshop?: string; locality?: string }) {
    const name = text(input.name, 'Name');
    const workshop = text(input.workshop ?? `Dar ${name}`, 'Workshop name');
    const locality = input.locality?.trim() ? text(input.locality, 'Locality') : null;
    return withSystemTx(async (db) => {
      const p = await db.query<{ id: string }>('INSERT INTO qatra.producers (display_name) VALUES ($1) RETURNING id', [name]);
      const producerId = p.rows[0]!.id;
      const w = await db.query<{ id: string }>(
        'INSERT INTO qatra.workshops (producer_id, name, public_locality) VALUES ($1, $2, $3) RETURNING id',
        [producerId, workshop, locality],
      );
      const code = await issueCode(db, producerId);
      await audit(db, 'producer.add', producerId, { workshop, locality });
      return { producerId, workshopId: w.rows[0]!.id, code };
    });
  },

  async listProducers(): Promise<ProducerRow[]> {
    return withSystemTx(async (db) => {
      const r = await db.query<ProducerRow>(
        `SELECT p.id, p.display_name, p.status, w.id AS workshop_id, w.name AS workshop_name, w.public_locality,
                EXISTS (SELECT 1 FROM qatra.access_credentials c WHERE c.producer_id = p.id AND c.revoked_at IS NULL) AS has_code,
                (SELECT max(c.last_used_at) FROM qatra.access_credentials c WHERE c.producer_id = p.id) AS last_login,
                (SELECT count(*)::int FROM qatra.devices d WHERE d.workshop_id = w.id) AS boxes,
                p.created_at
           FROM qatra.producers p
           LEFT JOIN LATERAL (SELECT * FROM qatra.workshops w WHERE w.producer_id = p.id ORDER BY created_at, id LIMIT 1) w ON true
          ORDER BY p.created_at, p.id`,
      );
      return r.rows;
    });
  },

  /** Lost or stolen card: a new code; the old one and every open session stop working. */
  async newCode(ref: string) {
    return withSystemTx(async (db) => {
      const p = await findProducer(db, ref);
      const code = await issueCode(db, p.id);
      const sessionsEnded = await endSessions(db, p.id);
      await audit(db, 'producer.new_code', p.id, { sessions_ended: sessionsEnded });
      return { name: p.display_name, code, sessionsEnded };
    });
  },

  /** Suspended: her code and her open sessions stop working; nothing is deleted. */
  async setStatus(ref: string, status: 'active' | 'suspended') {
    return withSystemTx(async (db) => {
      const p = await findProducer(db, ref);
      await db.query('UPDATE qatra.producers SET status = $2 WHERE id = $1', [p.id, status]);
      const sessionsEnded = status === 'suspended' ? await endSessions(db, p.id) : 0;
      await audit(db, status === 'suspended' ? 'producer.suspend' : 'producer.activate', p.id, { sessions_ended: sessionsEnded });
      return { name: p.display_name, sessionsEnded };
    });
  },

  async updateWorkshop(ref: string, input: { name?: string; locality?: string | null }) {
    if (input.name === undefined && input.locality === undefined) throw new AdminError('Nothing to change: give --name and/or --locality');
    return withSystemTx(async (db) => {
      const p = await findProducer(db, ref);
      const id = await workshopOf(db, p.id);
      const changes: Record<string, string | null> = {};
      if (input.name !== undefined) changes.name = text(input.name, 'Workshop name');
      if (input.locality !== undefined) changes.public_locality = input.locality?.trim() ? text(input.locality, 'Locality') : null;
      const cols = Object.keys(changes);
      await db.query(
        `UPDATE qatra.workshops SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`,
        [id, ...cols.map((c) => changes[c])],
      );
      await audit(db, 'workshop.update', id, changes);
      return { name: p.display_name, ...changes };
    });
  },

  /**
   * Registers a still box or an orchard sensor. Returns its MQTT username and a new password, shown
   * once (to flash the box and to add to the broker). Optionally installs it
   * in a producer's workshop.
   */
  async addDevice(input: { hardwareId?: string; label?: string; producer?: string; kind?: DeviceKind }) {
    const kind = input.kind ?? 'still_box';
    const hardwareId = text(input.hardwareId, 'Hardware id (ESP32 chip id / MAC)', 64);
    const label = input.label?.trim() ? text(input.label, 'Label') : null;
    return withSystemTx(async (db) => {
      const exists = await db.query('SELECT 1 FROM qatra.devices WHERE hardware_id = $1', [hardwareId]);
      if ((exists.rowCount ?? 0) > 0) throw new AdminError(`A device with hardware id ${hardwareId} is already registered`);
      const workshopId = input.producer ? await workshopOf(db, (await findProducer(db, input.producer)).id) : null;
      let username = newBoxUsername(kind);
      for (let i = 0; (await db.query('SELECT 1 FROM qatra.devices WHERE mqtt_username = $1', [username])).rowCount; i++) {
        if (i >= MAX_CODE_ATTEMPTS) throw new AdminError('Could not find a free box name, try again');
        username = newBoxUsername(kind);
      }
      const r = await db.query<{ id: string }>(
        `INSERT INTO qatra.devices (kind, hardware_id, mqtt_username, workshop_id, label)
         VALUES ($5, $1, $2, $3, $4) RETURNING id`,
        [hardwareId, username, workshopId, label, kind],
      );
      const id = r.rows[0]!.id;
      // Its threshold waits for readings in her soil (no default).
      if (kind === 'orchard_sensor') await db.query('INSERT INTO qatra.orchard_sensors (device_id) VALUES ($1)', [id]);
      await audit(db, 'device.add', id, { kind, hardware_id: hardwareId, mqtt_username: username, workshop_id: workshopId, label });
      return { id, mqttUsername: username, password: randomBytes(18).toString('base64url'), workshopId };
    });
  },

  /**
   * Installs a device in a producer's workshop, or removes it (producer = null).
   * Her past batches and readings stay hers. An orchard sensor moved to another
   * place loses its threshold: it was set for the soil it was in.
   */
  async assignDevice(deviceRef: string, producerRef: string | null) {
    return withSystemTx(async (db) => {
      const d = await findDevice(db, deviceRef);
      const p = producerRef ? await findProducer(db, producerRef) : null;
      const workshopId = p ? await workshopOf(db, p.id) : null;
      const before = await db.query<{ workshop_id: string | null }>('SELECT workshop_id FROM qatra.devices WHERE id = $1', [d.id]);
      await db.query('UPDATE qatra.devices SET workshop_id = $2 WHERE id = $1', [d.id, workshopId]);
      const moved = before.rows[0]!.workshop_id !== workshopId;
      const reset =
        moved &&
        ((
          await db.query(
            `UPDATE qatra.orchard_sensors SET moisture_threshold = NULL, last_alert_at = NULL
              WHERE device_id = $1 AND (moisture_threshold IS NOT NULL OR last_alert_at IS NOT NULL)`,
            [d.id],
          )
        ).rowCount ?? 0) > 0;
      await audit(db, workshopId ? 'device.assign' : 'device.unassign', d.id, { workshop_id: workshopId, threshold_reset: reset });
      return { mqttUsername: d.mqtt_username, producer: p?.display_name ?? null, workshopId, thresholdReset: reset };
    });
  },

  /**
   * The orchard sensor's moisture threshold, in its raw scale, chosen from its
   * own readings in her soil (`sensorReadings`); null removes it. Above it, the
   * soil is too dry and watering is recommended (at most every 12 hours).
   */
  async setSensorThreshold(deviceRef: string, value: number | null) {
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > SOIL_RAW_MAX)) {
      throw new AdminError(`The threshold is a raw sensor value: a whole number from 0 to ${SOIL_RAW_MAX}`);
    }
    return withSystemTx(async (db) => {
      const d = await findDevice(db, deviceRef);
      const r = await db.query<{ moisture_threshold: number | null }>(
        `SELECT s.moisture_threshold FROM qatra.orchard_sensors s WHERE s.device_id = $1`,
        [d.id],
      );
      if (!r.rows[0]) throw new AdminError(`${d.mqtt_username} is not an orchard sensor`);
      const old = r.rows[0].moisture_threshold;
      await db.query('UPDATE qatra.orchard_sensors SET moisture_threshold = $2 WHERE device_id = $1', [d.id, value]);
      await audit(db, 'sensor.threshold', d.id, { from: old, to: value });
      return { mqttUsername: d.mqtt_username, from: old, to: value };
    });
  },

  /** The sensor's latest readings (raw), to choose its threshold at installation. */
  async sensorReadings(deviceRef: string, limit = 20) {
    return withSystemTx(async (db) => {
      const d = await findDevice(db, deviceRef);
      const s = await db.query<{ id: string; moisture_threshold: number | null; last_alert_at: Date | null }>(
        'SELECT id, moisture_threshold, last_alert_at FROM qatra.orchard_sensors WHERE device_id = $1',
        [d.id],
      );
      if (!s.rows[0]) throw new AdminError(`${d.mqtt_username} is not an orchard sensor`);
      const r = await db.query<{ at: Date; soil_moisture_raw: number | null; air_temp_c: string | null; air_humidity_pct: string | null }>(
        `SELECT coalesce(measured_at, created_at) AS at, soil_moisture_raw, air_temp_c::text, air_humidity_pct::text
           FROM qatra.sensor_readings WHERE orchard_sensor_id = $1
          ORDER BY coalesce(measured_at, created_at) DESC, id LIMIT $2`,
        [s.rows[0].id, Math.min(Math.max(limit, 1), 500)],
      );
      return { mqttUsername: d.mqtt_username, threshold: s.rows[0].moisture_threshold, lastRecommendedAt: s.rows[0].last_alert_at, readings: r.rows };
    });
  },

  async listDevices(): Promise<DeviceRow[]> {
    return withSystemTx(async (db) => {
      const r = await db.query<DeviceRow>(
        `SELECT d.id, d.kind, d.hardware_id, d.mqtt_username, d.label, d.online, d.last_seen_at,
                p.display_name AS producer, w.name AS workshop_name
           FROM qatra.devices d
           LEFT JOIN qatra.workshops w ON w.id = d.workshop_id
           LEFT JOIN qatra.producers p ON p.id = w.producer_id
          ORDER BY d.created_at, d.id`,
      );
      return r.rows;
    });
  },

  async listProducts() {
    return withSystemTx(async (db) => {
      const r = await db.query<{ code: ProductType; name_fr: string; ratio_min: string | null; ratio_max: string | null; cost_per_litre_tnd: string | null }>(
        'SELECT code, name_fr, ratio_min::text, ratio_max::text, cost_per_litre_tnd::text FROM qatra.product_types ORDER BY sort_order',
      );
      return r.rows;
    });
  },

  /**
   * One end of the product's ratio range ("to check" flag, §2.6); null removes
   * it. From field data, never invented.
   */
  async setRatioLimit(product: string, end: 'min' | 'max', value: number | null) {
    if (!(PRODUCT_TYPES as readonly string[]).includes(product)) {
      throw new AdminError(`Product must be one of ${PRODUCT_TYPES.join(', ')}`);
    }
    if (value !== null) {
      if (!Number.isFinite(value) || value <= 0 || value > 10) throw new AdminError('The ratio must be above 0 and at most 10');
      if (Math.round(value * 10_000) !== value * 10_000) throw new AdminError('At most 4 decimals');
    }
    return withSystemTx(async (db) => {
      const r = await db.query<{ ratio_min: string | null; ratio_max: string | null }>(
        'SELECT ratio_min::text, ratio_max::text FROM qatra.product_types WHERE code = $1',
        [product],
      );
      const row = r.rows[0]!;
      const other = end === 'max' ? row.ratio_min : row.ratio_max;
      if (value !== null && other !== null) {
        if (end === 'max' && value <= Number(other)) throw new AdminError(`Must be above the minimum (${other})`);
        if (end === 'min' && value >= Number(other)) throw new AdminError(`Must be below the maximum (${other})`);
      }
      const old = end === 'max' ? row.ratio_max : row.ratio_min;
      await db.query(`UPDATE qatra.product_types SET ratio_${end} = $2 WHERE code = $1`, [product, value]);
      await audit(db, `product.ratio_${end}`, null, { product, from: old === null ? null : Number(old), to: value });
      return { product, from: old, to: value };
    });
  },

  /**
   * Estimated production cost per litre (flowers, gas, bottle, label), in TND;
   * null removes it. The price suggestion never goes below cost × 1.10 (§2.6).
   * From field data, never invented: no default.
   */
  async setProductCost(product: string, tnd: number | null) {
    if (!(PRODUCT_TYPES as readonly string[]).includes(product)) {
      throw new AdminError(`Product must be one of ${PRODUCT_TYPES.join(', ')}`);
    }
    if (tnd !== null) {
      if (!Number.isFinite(tnd) || tnd <= 0 || tnd > 1000) throw new AdminError('The cost must be above 0 and at most 1000 TND per litre');
      if (Math.round(tnd * 1000) !== tnd * 1000) throw new AdminError('At most 3 decimals (millimes)');
    }
    return withSystemTx(async (db) => {
      const r = await db.query<{ cost: string | null }>('SELECT cost_per_litre_tnd::text AS cost FROM qatra.product_types WHERE code = $1', [product]);
      const old = r.rows[0]!.cost;
      await db.query('UPDATE qatra.product_types SET cost_per_litre_tnd = $2 WHERE code = $1', [product, tnd]);
      await audit(db, 'product.cost_per_litre', null, { product, from: old === null ? null : Number(old), to: tnd });
      return { product, from: old, to: tnd };
    });
  },

  async events(limit = 30) {
    return withSystemTx(async (db) => {
      const r = await db.query<{ at: Date; action: string; target_id: string | null; details: object; operator: string | null }>(
        'SELECT at, action, target_id, details, operator FROM qatra.admin_events ORDER BY at DESC, id LIMIT $1',
        [Math.min(Math.max(limit, 1), 500)],
      );
      return r.rows;
    });
  },
};
