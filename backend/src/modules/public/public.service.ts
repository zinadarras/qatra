import { z } from 'zod';
import { withSystemTx } from '../../db/tx.js';
import { PUBLIC_TOKEN_PATTERN } from '../../domain/bottleCode.js';
import { logger } from '../../shared/logger.js';
import { Errors } from '../../shared/errors.js';
import { mqttService } from '../mqtt/mqtt.service.js';

export const PreorderBody = z
  .object({
    quantity: z.number().int().min(1).max(50),
    buyer_name: z.string().trim().min(2).max(80),
    buyer_phone: z.string().trim().regex(/^\+?[0-9 ]{6,20}$/, 'digits only'),
    pickup_market: z.string().trim().max(80).optional(),
  })
  .strict();
export type PreorderInput = z.infer<typeof PreorderBody>;

/**
 * What a buyer sees after scanning a bottle. Deliberately limited: no producer
 * name, no workshop name (it may contain her name), no exact address.
 */
export interface PublicBottleDto {
  bottle_code: string;
  product_type: string;
  volume_ml: number;
  distilled_on: string;
  /** floral water (kg) / flowers (kg) — indicative only */
  ratio: number | null;
  ratio_indicative: true;
  /** 'device' = weighed by the still box, 'manual' = declared by the producer */
  measured_by: 'device' | 'manual';
  locality: string | null;
  can_preorder: boolean;
}

function token(raw: string): string {
  if (!PUBLIC_TOKEN_PATTERN.test(raw)) throw Errors.notFound('Bottle');
  return raw;
}

const BOTTLE_SQL = `
  SELECT bo.id AS bottle_id, bo.bottle_code, bo.volume_ml, b.product_type, b.distilled_on, b.ratio::text AS ratio,
         b.origin, b.workshop_id, w.public_locality
    FROM qatra.qr_codes q
    JOIN qatra.bottles bo ON bo.id = q.bottle_id
    JOIN qatra.distillation_batches b ON b.id = bo.batch_id
    JOIN qatra.workshops w ON w.id = b.workshop_id
    JOIN qatra.producers p ON p.id = w.producer_id
   WHERE q.public_token = $1 AND q.revoked_at IS NULL`;

export const publicService = {
  async bottle(rawToken: string): Promise<PublicBottleDto> {
    const t = token(rawToken);
    return withSystemTx(async (db) => {
      const r = await db.query(`${BOTTLE_SQL}`, [t]);
      const row = r.rows[0];
      if (!row) throw Errors.notFound('Bottle');
      await db.query('UPDATE qatra.qr_codes SET scans = scans + 1 WHERE public_token = $1', [t]);
      const active = await db.query("SELECT 1 FROM qatra.workshops w JOIN qatra.producers p ON p.id = w.producer_id WHERE w.id = $1 AND p.status = 'active'", [row.workshop_id]);
      return {
        bottle_code: row.bottle_code,
        product_type: row.product_type,
        volume_ml: row.volume_ml,
        distilled_on: row.distilled_on,
        ratio: row.ratio === null ? null : Number(row.ratio),
        ratio_indicative: true,
        measured_by: row.origin,
        locality: row.public_locality,
        can_preorder: (active.rowCount ?? 0) > 0,
      };
    });
  },

  /** « اطلب مرة أخرى »: the pre-order goes straight to the producer who made this bottle. */
  async preorder(rawToken: string, input: PreorderInput): Promise<{ status: 'pending' }> {
    const t = token(rawToken);
    const devices = await withSystemTx(async (db) => {
      const r = await db.query(`${BOTTLE_SQL} AND p.status = 'active'`, [t]);
      const row = r.rows[0];
      if (!row) throw Errors.notFound('Bottle');
      await db.query(
        `INSERT INTO qatra.orders
           (workshop_id, product_type, quantity, source, volume_ml, buyer_name, buyer_phone, pickup_market, origin_bottle_id)
         VALUES ($1, $2, $3, 'reorder', $4, $5, $6, $7, $8)`,
        [row.workshop_id, row.product_type, input.quantity, row.volume_ml, input.buyer_name, input.buyer_phone,
          input.pickup_market || null, row.bottle_id],
      );
      const d = await db.query<{ mqtt_username: string }>(
        "SELECT mqtt_username FROM qatra.devices WHERE workshop_id = $1 AND kind = 'still_box'",
        [row.workshop_id],
      );
      return d.rows.map((x) => x.mqtt_username);
    });
    // « جاتك طلبية جديدة » on her still box (after commit; best effort).
    for (const device of devices) {
      try {
        mqttService.sendCommand(device, { v: 1, type: 'play_voice', voice_key: 'order_received' });
      } catch (err) {
        logger.warn({ err, device }, 'could not announce the order on the box');
      }
    }
    return { status: 'pending' };
  },
};
