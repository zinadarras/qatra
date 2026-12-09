import { z } from 'zod';
import { PRODUCT_TYPES } from '../../domain/productTypes.js';
import { SOIL_RAW_MAX } from '../../domain/orchard.js';
import { TARE_FAIL_REASONS } from '../../domain/tare.js';

/**
 * Device envelope, contract v1 (docs/MQTT.md). Identical whatever the
 * transport: MQTT live, MQTT backlog after reconnecting, BLE relay through
 * the producer's phone, or upload at a collection point.
 *
 * Integers on the wire (grams, centi-degrees, epoch seconds): no float
 * handling needed on the ESP32.
 */
export const ENVELOPE_VERSION = 1;

/** "<boot counter>-<sequence>": boot counter persisted in NVS, sequence in RAM. Unique per device. */
const MsgId = z.string().regex(/^\d{1,10}-\d{1,10}$/, 'msg_id must be "<boot>-<seq>"');
/** Batch id assigned by the box itself (it may be offline when the batch starts). */
const BatchRef = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);

const Common = {
  v: z.literal(ENVELOPE_VERSION),
  msg_id: MsgId,
  /** Epoch seconds, or null when the box clock was never synchronised (no RTC, offline). */
  ts: z.number().int().positive().nullable().default(null),
  /** Where `ts` comes from. */
  clock: z.enum(['ntp', 'rtc', 'none']).default('none'),
  uptime_ms: z.number().int().nonnegative().optional(),
  /** True when replayed from local storage after a disconnection. */
  backlog: z.boolean().default(false),
  /** Reserved: HMAC(device secret, payload) for end-to-end integrity through relays (ARCHITECTURE R2). */
  sig: z.string().max(128).optional(),
};

const WeightMeasurement = z.object({
  ...Common,
  type: z.literal('measurement'),
  batch_ref: BatchRef,
  kind: z.enum(['flower_weight', 'floral_water_weight']),
  unit: z.literal('g'),
  value: z.number().int().positive(),
});

const TemperatureMeasurement = z.object({
  ...Common,
  type: z.literal('measurement'),
  batch_ref: BatchRef,
  kind: z.literal('cooling_water_temp'),
  unit: z.literal('c_centi'), // 0.01 °C
  value: z.number().int().min(-5000).max(15000),
});

/** The producer pressed "start" on the box. product_type may be unknown (screen-less box, ARCHITECTURE A5). */
const BatchStartEvent = z.object({
  ...Common,
  type: z.literal('event'),
  event: z.literal('batch_start'),
  batch_ref: BatchRef,
  product_type: z.enum(PRODUCT_TYPES).optional(),
});

/**
 * The box zeroed its scale: answering a `tare` command (`request_id`), or after
 * its own tare button (no `request_id`). `removed_g` is the weight that was on
 * the scale and is now the zero (the empty container).
 */
const TareResult = z.object({
  ...Common,
  type: z.literal('tare_result'),
  request_id: z.uuid().optional(),
  status: z.enum(['done', 'failed']),
  removed_g: z.number().int().min(-200_000).max(200_000).optional(),
  reason: z.enum(TARE_FAIL_REASONS).optional(),
});

/**
 * Orchard sensor: one reading per wake (deep sleep in between). Any part may
 * be missing when that sensor failed (e.g. the DHT22 did not answer).
 * Soil: raw 12-bit ADC (capacitive, RISES as the soil dries); air in 0.01 °C
 * and 0.01 %.
 */
const OrchardReading = z
  .object({
    ...Common,
    type: z.literal('reading'),
    soil_moisture_raw: z.number().int().min(0).max(SOIL_RAW_MAX).optional(),
    air_temp_c_centi: z.number().int().min(-4000).max(8000).optional(),
    air_humidity_pct_centi: z.number().int().min(0).max(10000).optional(),
  })
  .refine(
    (r) => r.soil_moisture_raw !== undefined || r.air_temp_c_centi !== undefined || r.air_humidity_pct_centi !== undefined,
    'a reading needs at least one value',
  );

const Heartbeat = z.object({
  ...Common,
  type: z.literal('heartbeat'),
});

export const Envelope = z.union([WeightMeasurement, TemperatureMeasurement, BatchStartEvent, TareResult, OrchardReading, Heartbeat]);
export type Envelope = z.infer<typeof Envelope>;

/** `qatra/v1/dev/{id}/status` payload (retained; the broker publishes the LWT on disconnect). */
export const StatusPayload = z.object({
  v: z.literal(ENVELOPE_VERSION),
  state: z.enum(['online', 'offline']),
  firmware: z.string().max(40).optional(),
});
export type StatusPayload = z.infer<typeof StatusPayload>;
