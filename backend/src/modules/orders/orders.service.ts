import { z } from 'zod';
import type { Db } from '../../db/pool.js';
import { withProducerTx } from '../../db/tx.js';
import { numericToMillimes } from '../../domain/money.js';
import { AppError, Errors } from '../../shared/errors.js';
import { bottlingRepository as bottles } from '../bottling/bottling.repository.js';
import { shopErrors } from '../shop/shop.service.js';
import { workshopsService } from '../workshops/workshops.service.js';

export type OrderStatus = 'pending' | 'confirmed' | 'ready' | 'collected' | 'cancelled';

/** Allowed next steps; a finished order (collected / cancelled) no longer changes. */
const NEXT: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'ready', 'cancelled'],
  confirmed: ['ready', 'cancelled'],
  ready: ['collected', 'cancelled'],
  collected: [],
  cancelled: [],
};

export const OrderStatusBody = z.object({ status: z.enum(['confirmed', 'ready', 'collected', 'cancelled']) }).strict();
export const OrderIdParam = z.object({ id: z.string().uuid() });

export interface OrderDto {
  id: string;
  source: 'reorder' | 'shop';
  product_type: string;
  quantity: number;
  volume_ml: number | null;
  buyer_name: string | null;
  buyer_phone: string | null;
  pickup_market: string | null;
  status: OrderStatus;
  created_at: string;
  /** shop orders only */
  tracking_code: string | null;
  unit_price_millimes: number | null;
  total_millimes: number | null;
  buyer_message: string | null;
}

const COLUMNS = `o.id, o.source, o.product_type, o.quantity, o.volume_ml, o.buyer_name, o.buyer_phone,
  coalesce(o.pickup_market, s.pickup) AS pickup_market, o.status, o.created_at, o.tracking_code,
  o.unit_price_tnd::text AS unit_price, o.buyer_message`;
const FROM = 'qatra.orders o LEFT JOIN qatra.shop_offers s ON s.id = o.offer_id';

function toDto(o: Record<string, unknown>): OrderDto {
  const unit = o.unit_price === null ? null : numericToMillimes(o.unit_price as string);
  const { unit_price: _unit, ...rest } = o;
  return {
    ...(rest as unknown as OrderDto),
    created_at: (o.created_at as Date).toISOString(),
    unit_price_millimes: unit,
    total_millimes: unit === null ? null : unit * (o.quantity as number),
  };
}

interface OrderRow {
  status: OrderStatus;
  source: 'reorder' | 'shop';
  product_type: string;
  volume_ml: number | null;
  quantity: number;
  unit_price: string | null;
}

/**
 * Shop orders move real bottles:
 * - accepted (confirmed / ready): that many of her "sell" bottles are reserved for it, oldest first;
 * - cancelled after that: they go back in stock;
 * - collected: they are sold at the price frozen when the buyer ordered (channel 'shop').
 * Pre-orders from a bottle page (source 'reorder') only change status, as before.
 */
async function moveBottles(db: Db, workshopId: string, orderId: string, o: OrderRow, to: OrderStatus): Promise<void> {
  if (o.source !== 'shop') return;
  const accepting = o.status === 'pending' && (to === 'confirmed' || to === 'ready');
  if (accepting) {
    const free = await db.query<{ id: string }>(
      `SELECT bo.id FROM qatra.bottles bo JOIN qatra.distillation_batches b ON b.id = bo.batch_id
        WHERE b.workshop_id = $1 AND b.product_type = $2 AND bo.volume_ml = $3
          AND b.sale_decision = 'sell' AND bo.status = 'in_stock'
        ORDER BY bo.created_at, bo.id
        LIMIT $4 FOR UPDATE OF bo`,
      [workshopId, o.product_type, o.volume_ml, o.quantity],
    );
    if (free.rows.length < o.quantity) throw shopErrors.notEnoughBottles(free.rows.length);
    for (const { id } of free.rows) {
      await db.query("UPDATE qatra.bottles SET status = 'reserved', reserved_for_order_id = $2 WHERE id = $1", [id, orderId]);
      await bottles.insertMovement(db, id, 'reserved', { orderId });
    }
    return;
  }
  if (o.status === 'pending') return; // refused before anything was reserved
  const held = await db.query<{ id: string }>(
    "SELECT id FROM qatra.bottles WHERE reserved_for_order_id = $1 AND status = 'reserved' FOR UPDATE",
    [orderId],
  );
  if (to === 'cancelled') {
    for (const { id } of held.rows) {
      await db.query("UPDATE qatra.bottles SET status = 'in_stock', reserved_for_order_id = NULL WHERE id = $1", [id]);
      await bottles.insertMovement(db, id, 'released', { orderId });
    }
  } else if (to === 'collected') {
    for (const { id } of held.rows) {
      const s = await db.query<{ id: string }>(
        "INSERT INTO qatra.sales (bottle_id, order_id, price_tnd, channel) VALUES ($1, $2, $3, 'shop') RETURNING id",
        [id, orderId, o.unit_price],
      );
      await db.query("UPDATE qatra.bottles SET status = 'sold' WHERE id = $1", [id]);
      await bottles.insertMovement(db, id, 'sold', { orderId, saleId: s.rows[0]!.id });
    }
  }
}

/** طلبيات: pre-orders from her bottle pages and orders from the online shop. */
export const ordersService = {
  async list(producerId: string): Promise<{ items: OrderDto[]; new_count: number }> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const r = await db.query(
        `SELECT ${COLUMNS} FROM ${FROM} WHERE o.workshop_id = $1
          ORDER BY (o.status IN ('collected', 'cancelled')), o.created_at DESC LIMIT 100`,
        [workshopId],
      );
      const items = r.rows.map(toDto);
      return { items, new_count: items.filter((o) => o.status === 'pending').length };
    });
  },

  async setStatus(producerId: string, orderId: string, status: OrderStatus): Promise<OrderDto> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const cur = await db.query<OrderRow>(
        `SELECT status, source, product_type, volume_ml, quantity, unit_price_tnd::text AS unit_price
           FROM qatra.orders WHERE id = $1 AND workshop_id = $2 FOR UPDATE`,
        [orderId, workshopId],
      );
      const o = cur.rows[0];
      if (!o) throw Errors.notFound('Order');
      if (!NEXT[o.status].includes(status)) {
        throw new AppError(409, 'ORDER_STATUS', 'err_generic', `Cannot go from ${o.status} to ${status}`);
      }
      await moveBottles(db, workshopId, orderId, o, status);
      await db.query('UPDATE qatra.orders SET status = $2 WHERE id = $1', [orderId, status]);
      const r = await db.query(`SELECT ${COLUMNS} FROM ${FROM} WHERE o.id = $1`, [orderId]);
      return toDto(r.rows[0]);
    });
  },
};
