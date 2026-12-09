import type { Db } from '../../db/pool.js';
import { withSystemTx } from '../../db/tx.js';
import { generateBatchCode } from '../../domain/batchCode.js';
import { todayInTunisia } from '../../domain/dates.js';
import { AppError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { alertsService } from '../alerts/alerts.service.js';
import { addWeight, lockForMeasurement, recalculate } from '../batches/batchCore.js';
import { batchesRepository as batches, type MeasurementSource, type TimeQuality } from '../batches/batches.repository.js';
import { devicesRepository as devices, type DeviceRow } from '../devices/devices.repository.js';
import { tareRepository as tares } from '../devices/tare.repository.js';
import { orchardService } from '../orchard/orchard.service.js';
import { Envelope } from './envelope.js';

export type Channel = 'mqtt_live' | 'mqtt_backlog' | 'ble_relay' | 'collection_point';

const SOURCE: Record<Channel, MeasurementSource> = {
  mqtt_live: 'device_mqtt',
  mqtt_backlog: 'device_mqtt',
  ble_relay: 'device_ble',
  collection_point: 'collection_point',
};

/**
 * `ack: true` tells the device it may delete the message from its local
 * store. Messages that cannot be processed *yet* (unknown or unassigned
 * device) are NOT acknowledged, so the box keeps them and resends later.
 */
export type IngestOutcome = {
  msgId: string | null;
  ack: boolean;
  /** Set when this message completed a batch (both weights and product known). */
  completedBatchRef?: string;
} & (
  | { status: 'accepted' }
  | { status: 'duplicate' }
  | { status: 'rejected'; reason: string }
);

const MAX_CODE_ATTEMPTS = 5;

function timeOf(env: Envelope): { measuredAt: Date | null; timeQuality: Extract<TimeQuality, 'device_rtc' | 'device_ntp' | 'server_received'> } {
  if (env.ts === null) return { measuredAt: null, timeQuality: 'server_received' };
  return { measuredAt: new Date(env.ts * 1000), timeQuality: env.clock === 'rtc' ? 'device_rtc' : 'device_ntp' };
}

/** Find the batch a box refers to, creating it on first sight (the box may have started it offline). */
async function batchForDevice(
  db: Db,
  device: DeviceRow & { workshop_id: string },
  batchRef: string,
  env: Envelope,
): Promise<{ id: string; workshopId: string; created: boolean }> {
  const existing = await batches.findIdByDeviceRef(db, device.id, batchRef);
  if (existing) return { ...existing, created: false };

  const distilledOn = env.ts === null ? todayInTunisia() : todayInTunisia(new Date(env.ts * 1000));
  const productType = env.type === 'event' ? (env.product_type ?? null) : null;
  for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
    const id = await batches.insert(db, {
      workshopId: device.workshop_id,
      productType,
      batchCode: generateBatchCode(distilledOn),
      distilledOn,
      origin: 'device',
      deviceId: device.id,
      deviceBatchRef: batchRef,
      clientRef: null,
    });
    if (id) return { id, workshopId: device.workshop_id, created: true };
    const raced = await batches.findIdByDeviceRef(db, device.id, batchRef);
    if (raced) return { ...raced, created: false };
  }
  throw new Error('could not allocate a unique batch code');
}

/** The box zeroed its scale (answer to the app, or its own button). Never touches recorded weights. */
async function recordTare(
  db: Db,
  device: DeviceRow & { workshop_id: string },
  env: Extract<Envelope, { type: 'tare_result' }>,
): Promise<IngestOutcome> {
  if (await tares.answeredBy(db, device.id, env.msg_id)) return { status: 'duplicate', msgId: env.msg_id, ack: true };
  const answer = {
    deviceId: device.id,
    status: env.status,
    at: env.ts === null ? new Date() : new Date(env.ts * 1000),
    removedG: env.removed_g ?? null,
    reason: env.status === 'failed' ? (env.reason ?? null) : null,
    msgId: env.msg_id,
  };
  if (env.request_id) {
    const matched = await tares.answer(db, { ...answer, requestId: env.request_id });
    // Unknown, another box's or already answered: keep nothing, but free the box's memory.
    if (!matched) return { status: 'rejected', reason: 'unknown_tare_request', msgId: env.msg_id, ack: true };
  } else {
    await tares.recordFromBox(db, { ...answer, workshopId: device.workshop_id });
  }
  return { status: 'accepted', msgId: env.msg_id, ack: true };
}

async function statusOf(db: Db, workshopId: string, batchId: string): Promise<string | undefined> {
  return (await batches.findSummary(db, workshopId, batchId))?.status;
}

/**
 * Transport-agnostic ingestion of device envelopes. Uses the SAME batch core
 * as manual entry (batchCore.ts): one batch and measurement system.
 */
export const ingestionService = {
  async ingest(deviceUsername: string, raw: unknown, channel: Channel): Promise<IngestOutcome> {
    const parsed = Envelope.safeParse(raw);
    if (!parsed.success) {
      const msgId = typeof (raw as { msg_id?: unknown })?.msg_id === 'string' ? (raw as { msg_id: string }).msg_id : null;
      logger.warn({ deviceUsername, issues: parsed.error.issues.slice(0, 3) }, 'invalid device envelope');
      // Permanently invalid: acknowledge so the box does not resend it forever.
      return { status: 'rejected', reason: 'invalid_envelope', msgId, ack: msgId !== null };
    }
    const env = parsed.data;

    return withSystemTx(async (db) => {
      const device = await devices.findByMqttUsername(db, deviceUsername);
      if (!device) return { status: 'rejected', reason: 'unknown_device', msgId: env.msg_id, ack: false };
      await devices.markSeen(db, device.id);
      if (env.type === 'heartbeat') return { status: 'accepted', msgId: env.msg_id, ack: true };
      if (env.type === 'reading') {
        if (device.kind !== 'orchard_sensor') {
          return { status: 'rejected', reason: 'unsupported_for_device_kind', msgId: env.msg_id, ack: true };
        }
        if (!device.workshop_id) return { status: 'rejected', reason: 'device_unassigned', msgId: env.msg_id, ack: false };
        const { measuredAt, timeQuality } = timeOf(env);
        const status = await orchardService.ingestReading(db, { id: device.id, workshop_id: device.workshop_id }, {
          msgId: env.msg_id,
          soilRaw: env.soil_moisture_raw ?? null,
          airTempC: env.air_temp_c_centi === undefined ? null : (env.air_temp_c_centi / 100).toFixed(2),
          airHumidityPct: env.air_humidity_pct_centi === undefined ? null : (env.air_humidity_pct_centi / 100).toFixed(2),
          measuredAt,
          timeQuality,
        });
        return { status, msgId: env.msg_id, ack: true };
      }
      if (device.kind !== 'still_box') {
        return { status: 'rejected', reason: 'unsupported_for_device_kind', msgId: env.msg_id, ack: true };
      }
      if (!device.workshop_id) {
        return { status: 'rejected', reason: 'device_unassigned', msgId: env.msg_id, ack: false };
      }
      const assigned = { ...device, workshop_id: device.workshop_id };
      if (env.type === 'tare_result') return recordTare(db, assigned, env);
      const batch = await batchForDevice(db, assigned, env.batch_ref, env);

      try {
        const before = await statusOf(db, batch.workshopId, batch.id);
        await lockForMeasurement(db, batch.workshopId, batch.id);

        if (env.type === 'event') {
          // batch_start: creating the batch was the effect. A product sent later fills a missing one.
          const current = await batches.findSummary(db, batch.workshopId, batch.id);
          if (env.product_type && current && current.product_type === null) {
            await batches.setProductType(db, batch.id, env.product_type);
            await recalculate(db, batch.workshopId, batch.id);
          } else if (!batch.created) {
            return { status: 'duplicate', msgId: env.msg_id, ack: true };
          }
        } else {
          const { measuredAt, timeQuality } = timeOf(env);
          const common = {
            source: SOURCE[channel],
            deviceId: device.id,
            deviceMsgId: env.msg_id,
            measuredAt,
            timeQuality,
          };
          const celsius = (env.value / 100).toFixed(2);
          const outcome =
            env.kind === 'cooling_water_temp'
              ? await batches.insertMeasurement(db, {
                  batchId: batch.id,
                  kind: 'cooling_water_temp',
                  value: celsius,
                  unit: 'celsius',
                  ...common,
                })
              : await addWeight(db, batch.workshopId, batch.id, { kind: env.kind, grams: env.value, ...common });
          if (outcome === 'duplicate') return { status: 'duplicate', msgId: env.msg_id, ack: true };
          if (env.kind === 'cooling_water_temp') {
            await alertsService.onCoolingReading(db, batch.workshopId, batch.id, celsius);
          }
        }

        const after = await statusOf(db, batch.workshopId, batch.id);
        return {
          status: 'accepted',
          msgId: env.msg_id,
          ack: true,
          ...(before !== 'complete' && after === 'complete' ? { completedBatchRef: env.batch_ref } : {}),
        };
      } catch (err) {
        if (err instanceof AppError && err.status === 409) {
          // Locked or cancelled batch: will never be accepted, acknowledge to free the box.
          return { status: 'rejected', reason: err.code.toLowerCase(), msgId: env.msg_id, ack: true };
        }
        throw err;
      }
    });
  },

  /** Several envelopes from one device (backlog flush, BLE relay, collection point); logs one sync event. */
  async ingestMany(deviceUsername: string, raws: unknown[], channel: Channel): Promise<IngestOutcome[]> {
    const startedAt = new Date();
    const results: IngestOutcome[] = [];
    for (const raw of raws) results.push(await ingestionService.ingest(deviceUsername, raw, channel));
    await ingestionService.recordSync(deviceUsername, channel, results, startedAt);
    return results;
  },

  async recordSync(deviceUsername: string, channel: Channel, results: IngestOutcome[], startedAt: Date): Promise<void> {
    await withSystemTx(async (db) => {
      const device = await devices.findByMqttUsername(db, deviceUsername);
      await devices.recordSync(db, {
        deviceId: device?.id ?? null,
        channel,
        received: results.length,
        accepted: results.filter((r) => r.status === 'accepted').length,
        duplicates: results.filter((r) => r.status === 'duplicate').length,
        rejected: results.filter((r) => r.status === 'rejected').length,
        startedAt,
      });
    });
  },
};
