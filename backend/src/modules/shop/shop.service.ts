import { z } from 'zod';
import { CALIBRATION } from '../../config/calibration.js';
import type { Db } from '../../db/pool.js';
import { withProducerTx, withSystemTx } from '../../db/tx.js';
import { generateTrackingCode, TRACKING_CODE_PATTERN } from '../../domain/bottleCode.js';
import { millimesToTndString, numericToMillimes, tndToMillimes } from '../../domain/money.js';
import { PRODUCT_TYPES } from '../../domain/productTypes.js';
import { AppError, Errors } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { mqttService } from '../mqtt/mqtt.service.js';
import { workshopsService } from '../workshops/workshops.service.js';

export const shopErrors = {
  offerExists: () =>
    new AppError(409, 'OFFER_EXISTS', 'err_offer_exists', 'An offer already exists for this product and size: change it instead'),
  offerUnavailable: () => new AppError(404, 'OFFER_UNAVAILABLE', 'err_offer_unavailable', 'This offer is no longer available'),
  notEnoughBottles: (available: number) =>
    new AppError(409, 'NOT_ENOUGH_BOTTLES', 'err_not_enough_bottles', `Only ${available} bottle(s) left`, { available }),
};

const volume = z.number().int().refine((v) => (CALIBRATION.bottleSizesMl as readonly number[]).includes(v), {
  message: `one of ${CALIBRATION.bottleSizesMl.join(', ')}`,
});
const price = z.number().positive().max(10000);

export const OfferBody = z
  .object({
    product_type: z.enum(PRODUCT_TYPES),
    volume_ml: volume,
    price_tnd: price,
    pickup: z.string().trim().min(2).max(120),
  })
  .strict();
export const OfferPatch = z
  .object({ price_tnd: price.optional(), pickup: z.string().trim().min(2).max(120).optional(), active: z.boolean().optional() })
  .strict()
  .refine((o) => Object.keys(o).length > 0, 'nothing to change');
export const OfferIdParam = z.object({ id: z.string().uuid() });
export const ShopQuery = z.object({ product: z.enum(PRODUCT_TYPES).optional() });

export const ShopOrderBody = z
  .object({
    offer_id: z.string().uuid(),
    quantity: z.number().int().min(1).max(50),
    buyer_name: z.string().trim().min(2).max(80),
    buyer_phone: z.string().trim().regex(/^\+?[0-9 ]{6,20}$/, 'digits only'),
    message: z.string().trim().max(300).optional(),
  })
  .strict();

export type OfferInput = z.infer<typeof OfferBody>;
export type OfferPatchInput = z.infer<typeof OfferPatch>;
export type ShopOrderInput = z.infer<typeof ShopOrderBody>;

export interface OfferDto {
  id: string;
  product_type: string;
  volume_ml: number;
  price_millimes: number;
  pickup: string;
  active: boolean;
  /** bottles a buyer can order now: ready bottles − orders waiting for her answer */
  available: number;
  /** her labelled bottles of this kind, decided "sell", at home */
  ready_bottles: number;
  /** bottles in shop orders she has not answered yet */
  waiting_orders: number;
}

export interface PublicOfferDto {
  offer_id: string;
  product_type: string;
  volume_ml: number;
  price_millimes: number;
  pickup: string;
  available: number;
  /** village shown publicly; never her name */
  locality: string | null;
  /** median ratio of her last complete batches of this product: indicative only */
  ratio: number | null;
}

export interface TrackingDto {
  tracking_code: string;
  status: 'pending' | 'confirmed' | 'ready' | 'collected' | 'cancelled';
  product_type: string;
  volume_ml: number;
  quantity: number;
  unit_price_millimes: number;
  total_millimes: number;
  pickup: string | null;
  locality: string | null;
  created_at: string;
  updated_at: string;
}

/** Ready bottles and orders waiting for her answer, per product and size, for one workshop. */
async function stockFor(db: Db, workshopId: string, product: string, volumeMl: number): Promise<{ ready: number; waiting: number }> {
  const r = await db.query<{ ready: number; waiting: number }>(
    `SELECT (SELECT count(*)::int
               FROM qatra.bottles bo JOIN qatra.distillation_batches b ON b.id = bo.batch_id
              WHERE b.workshop_id = $1 AND b.product_type = $2 AND bo.volume_ml = $3
                AND b.sale_decision = 'sell' AND bo.status = 'in_stock') AS ready,
            (SELECT coalesce(sum(quantity), 0)::int
               FROM qatra.orders
              WHERE workshop_id = $1 AND source = 'shop' AND status = 'pending'
                AND product_type = $2 AND volume_ml = $3) AS waiting`,
    [workshopId, product, volumeMl],
  );
  return r.rows[0]!;
}

const available = (s: { ready: number; waiting: number }) => Math.max(s.ready - s.waiting, 0);

interface OfferRow {
  id: string;
  workshop_id: string;
  product_type: string;
  volume_ml: number;
  price_tnd: string;
  pickup: string;
  active: boolean;
}

async function offerDto(db: Db, o: OfferRow): Promise<OfferDto> {
  const s = await stockFor(db, o.workshop_id, o.product_type, o.volume_ml);
  return {
    id: o.id,
    product_type: o.product_type,
    volume_ml: o.volume_ml,
    price_millimes: numericToMillimes(o.price_tnd),
    pickup: o.pickup,
    active: o.active,
    available: available(s),
    ready_bottles: s.ready,
    waiting_orders: s.waiting,
  };
}

const OFFER_COLUMNS = 'id, workshop_id, product_type, volume_ml, price_tnd::text, pickup, active';

function priceToNumeric(tnd: number): string {
  try {
    return millimesToTndString(tndToMillimes(tnd));
  } catch {
    throw Errors.validation([{ path: 'price_tnd', message: 'at most 3 decimals' }]);
  }
}

export const shopService = {
  // ----- her shop -----------------------------------------------------------
  async listOffers(producerId: string): Promise<OfferDto[]> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const r = await db.query<OfferRow>(
        `SELECT ${OFFER_COLUMNS} FROM qatra.shop_offers o
           JOIN qatra.product_types t ON t.code = o.product_type
          WHERE workshop_id = $1 ORDER BY t.sort_order, volume_ml`,
        [workshopId],
      );
      return Promise.all(r.rows.map((o) => offerDto(db, o)));
    });
  },

  async createOffer(producerId: string, input: OfferInput): Promise<OfferDto> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const r = await db.query<OfferRow>(
        `INSERT INTO qatra.shop_offers (workshop_id, product_type, volume_ml, price_tnd, pickup)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (workshop_id, product_type, volume_ml) DO NOTHING
         RETURNING ${OFFER_COLUMNS}`,
        [workshopId, input.product_type, input.volume_ml, priceToNumeric(input.price_tnd), input.pickup],
      );
      if (!r.rows[0]) throw shopErrors.offerExists();
      return offerDto(db, r.rows[0]);
    });
  },

  async updateOffer(producerId: string, offerId: string, patch: OfferPatchInput): Promise<OfferDto> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const r = await db.query<OfferRow>(
        `UPDATE qatra.shop_offers
            SET price_tnd = coalesce($3, price_tnd), pickup = coalesce($4, pickup), active = coalesce($5, active)
          WHERE id = $1 AND workshop_id = $2
          RETURNING ${OFFER_COLUMNS}`,
        [offerId, workshopId, patch.price_tnd === undefined ? null : priceToNumeric(patch.price_tnd), patch.pickup ?? null, patch.active ?? null],
      );
      if (!r.rows[0]) throw Errors.notFound('Offer');
      return offerDto(db, r.rows[0]);
    });
  },

  // ----- public: catalogue, order, tracking --------------------------------
  /** Active offers of active producers that still have bottles. Never a producer's name. */
  async catalogue(product?: string): Promise<PublicOfferDto[]> {
    return withSystemTx(async (db) => {
      const r = await db.query<OfferRow & { public_locality: string | null; ratio: string | null }>(
        `SELECT o.id, o.workshop_id, o.product_type, o.volume_ml, o.price_tnd::text, o.pickup, o.active, w.public_locality,
                (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY x.ratio)::numeric(7,3)::text
                   FROM (SELECT b.ratio FROM qatra.distillation_batches b
                          WHERE b.workshop_id = o.workshop_id AND b.product_type = o.product_type
                            AND b.status = 'complete' AND b.ratio IS NOT NULL
                          ORDER BY b.distilled_on DESC LIMIT 5) x) AS ratio
           FROM qatra.shop_offers o
           JOIN qatra.workshops w ON w.id = o.workshop_id
           JOIN qatra.producers p ON p.id = w.producer_id
           JOIN qatra.product_types t ON t.code = o.product_type
          WHERE o.active AND p.status = 'active' AND ($1::text IS NULL OR o.product_type = $1)
          ORDER BY t.sort_order, o.price_tnd`,
        [product ?? null],
      );
      const out: PublicOfferDto[] = [];
      for (const o of r.rows) {
        const n = available(await stockFor(db, o.workshop_id, o.product_type, o.volume_ml));
        if (n === 0) continue;
        out.push({
          offer_id: o.id,
          product_type: o.product_type,
          volume_ml: o.volume_ml,
          price_millimes: numericToMillimes(o.price_tnd),
          pickup: o.pickup,
          available: n,
          locality: o.public_locality,
          ratio: o.ratio === null ? null : Number(o.ratio),
        });
      }
      return out;
    });
  },

  /** A buyer orders; she pays on pickup. Her still box announces the order. */
  async order(input: ShopOrderInput): Promise<{ tracking_code: string; status: 'pending'; total_millimes: number; pickup: string }> {
    const { result, devices } = await withSystemTx(async (db) => {
      // Lock the offer: two buyers cannot both take the last bottle.
      const o = (
        await db.query<OfferRow>(
          `SELECT o.id, o.workshop_id, o.product_type, o.volume_ml, o.price_tnd::text, o.pickup, o.active
             FROM qatra.shop_offers o
             JOIN qatra.workshops w ON w.id = o.workshop_id
             JOIN qatra.producers p ON p.id = w.producer_id
            WHERE o.id = $1 AND o.active AND p.status = 'active'
            FOR UPDATE OF o`,
          [input.offer_id],
        )
      ).rows[0];
      if (!o) throw shopErrors.offerUnavailable();
      const left = available(await stockFor(db, o.workshop_id, o.product_type, o.volume_ml));
      if (input.quantity > left) throw shopErrors.notEnoughBottles(left);

      const recent = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM qatra.orders
          WHERE source = 'shop' AND buyer_phone = $1 AND created_at > now() - make_interval(mins => $2)`,
        [input.buyer_phone, CALIBRATION.shopOrdersPerPhoneWindowMinutes],
      );
      if (recent.rows[0]!.n >= CALIBRATION.shopOrdersPerPhoneMax) throw Errors.tooManyAttempts();

      let code = '';
      for (let attempt = 0; ; attempt++) {
        code = generateTrackingCode();
        const r = await db.query(
          `INSERT INTO qatra.orders
             (workshop_id, product_type, quantity, source, volume_ml, buyer_name, buyer_phone, buyer_message,
              offer_id, unit_price_tnd, tracking_code)
           VALUES ($1, $2, $3, 'shop', $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (tracking_code) DO NOTHING`,
          [o.workshop_id, o.product_type, input.quantity, o.volume_ml, input.buyer_name, input.buyer_phone,
            input.message || null, o.id, o.price_tnd, code],
        );
        if (r.rowCount === 1) break;
        if (attempt >= 4) throw new Error('could not allocate a tracking code');
      }
      const d = await db.query<{ mqtt_username: string }>(
        "SELECT mqtt_username FROM qatra.devices WHERE workshop_id = $1 AND kind = 'still_box'",
        [o.workshop_id],
      );
      return {
        result: {
          tracking_code: code,
          status: 'pending' as const,
          total_millimes: numericToMillimes(o.price_tnd) * input.quantity,
          pickup: o.pickup,
        },
        devices: d.rows.map((x) => x.mqtt_username),
      };
    });
    for (const device of devices) {
      try {
        mqttService.sendCommand(device, { v: 1, type: 'play_voice', voice_key: 'order_received' });
      } catch (err) {
        logger.warn({ err, device }, 'could not announce the order on the box');
      }
    }
    return result;
  },

  /** The buyer follows her order with its code. No names, no phone numbers. */
  async track(rawCode: string): Promise<TrackingDto> {
    const code = rawCode.trim().toUpperCase();
    if (!TRACKING_CODE_PATTERN.test(code)) throw Errors.notFound('Order');
    return withSystemTx(async (db) => {
      const r = await db.query(
        `SELECT o.tracking_code, o.status, o.product_type, o.volume_ml, o.quantity, o.unit_price_tnd::text AS unit_price,
                s.pickup, w.public_locality AS locality, o.created_at, o.updated_at
           FROM qatra.orders o
           JOIN qatra.workshops w ON w.id = o.workshop_id
           LEFT JOIN qatra.shop_offers s ON s.id = o.offer_id
          WHERE o.tracking_code = $1`,
        [code],
      );
      const o = r.rows[0];
      if (!o) throw Errors.notFound('Order');
      const unit = numericToMillimes(o.unit_price);
      return {
        tracking_code: o.tracking_code,
        status: o.status,
        product_type: o.product_type,
        volume_ml: o.volume_ml,
        quantity: o.quantity,
        unit_price_millimes: unit,
        total_millimes: unit * o.quantity,
        pickup: o.pickup,
        locality: o.locality,
        created_at: (o.created_at as Date).toISOString(),
        updated_at: (o.updated_at as Date).toISOString(),
      };
    });
  },
};
