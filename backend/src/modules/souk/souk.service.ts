import type { Db } from '../../db/pool.js';
import { withProducerTx } from '../../db/tx.js';
import { millimesToTndString, numericToMillimes, tndToMillimes } from '../../domain/money.js';
import { AppError, Errors } from '../../shared/errors.js';
import { bottlingRepository as bottles } from '../bottling/bottling.repository.js';
import { workshopsService } from '../workshops/workshops.service.js';
import type { CloseInput, TakeInput } from './souk.schemas.js';

export const soukErrors = {
  alreadyOpen: () => new AppError(409, 'SOUK_ALREADY_OPEN', 'err_souk_open', 'A souk day is already open'),
  closed: () => new AppError(409, 'SOUK_CLOSED', 'err_souk_closed', 'This souk day is already closed'),
  missingLine: (product: string, volume: number) =>
    new AppError(400, 'SOUK_LINE_MISSING', 'err_invalid_input', `Returns and price missing for ${product} ${volume} ml`),
  tooManyReturned: (product: string, volume: number) =>
    new AppError(400, 'SOUK_TOO_MANY_RETURNED', 'err_invalid_input', `More returns than bottles taken for ${product} ${volume} ml`),
};

interface Group {
  product_type: string;
  volume_ml: number;
  count: number;
}

export interface SoukOverviewDto {
  open: null | { id: string; market_name: string; opened_at: string; taken: Group[] };
  /** bottles she decided to sell, at home, ready to take */
  available: Group[];
  history: Array<{ id: string; market_name: string; opened_at: string; closed_at: string; total_tnd: number; sold: number }>;
}

const key = (p: string, v: number) => `${p}|${v}`;

async function openDayFor(db: Db, workshopId: string, dayId: string): Promise<void> {
  const r = await db.query<{ closed_at: Date | null }>(
    'SELECT closed_at FROM qatra.souk_days WHERE id = $1 AND workshop_id = $2 FOR UPDATE',
    [dayId, workshopId],
  );
  if (!r.rows[0]) throw Errors.notFound('Souk day');
  if (r.rows[0].closed_at) throw soukErrors.closed();
}

async function available(db: Db, workshopId: string): Promise<Group[]> {
  const r = await db.query(
    `SELECT b.product_type, bo.volume_ml, count(*)::int AS count
       FROM qatra.bottles bo JOIN qatra.distillation_batches b ON b.id = bo.batch_id
      WHERE b.workshop_id = $1 AND b.sale_decision = 'sell' AND bo.status = 'in_stock'
      GROUP BY b.product_type, bo.volume_ml
      ORDER BY b.product_type, bo.volume_ml`,
    [workshopId],
  );
  return r.rows as Group[];
}

async function taken(db: Db, dayId: string): Promise<Group[]> {
  const r = await db.query(
    `SELECT b.product_type, bo.volume_ml, count(*)::int AS count
       FROM qatra.souk_day_bottles sb
       JOIN qatra.bottles bo ON bo.id = sb.bottle_id
       JOIN qatra.distillation_batches b ON b.id = bo.batch_id
      WHERE sb.souk_day_id = $1
      GROUP BY b.product_type, bo.volume_ml
      ORDER BY b.product_type, bo.volume_ml`,
    [dayId],
  );
  return r.rows as Group[];
}

export const soukService = {
  async overview(producerId: string): Promise<SoukOverviewDto> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const open = await db.query<{ id: string; market_name: string; opened_at: Date }>(
        'SELECT id, market_name, opened_at FROM qatra.souk_days WHERE workshop_id = $1 AND closed_at IS NULL',
        [workshopId],
      );
      const hist = await db.query(
        `SELECT d.id, d.market_name, d.opened_at, d.closed_at, d.total_tnd,
                (SELECT count(*)::int FROM qatra.sales s WHERE s.souk_day_id = d.id) AS sold
           FROM qatra.souk_days d
          WHERE d.workshop_id = $1 AND d.closed_at IS NOT NULL
          ORDER BY d.opened_at DESC LIMIT 30`,
        [workshopId],
      );
      const o = open.rows[0];
      return {
        open: o
          ? { id: o.id, market_name: o.market_name, opened_at: o.opened_at.toISOString(), taken: await taken(db, o.id) }
          : null,
        available: await available(db, workshopId),
        history: hist.rows.map((h) => ({
          id: h.id,
          market_name: h.market_name,
          opened_at: h.opened_at.toISOString(),
          closed_at: h.closed_at.toISOString(),
          total_tnd: numericToMillimes(h.total_tnd) / 1000,
          sold: h.sold,
        })),
      };
    });
  },

  async open(producerId: string, marketName: string): Promise<{ id: string }> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const r = await db.query<{ id: string }>(
        `INSERT INTO qatra.souk_days (workshop_id, market_name) VALUES ($1, $2)
         ON CONFLICT (workshop_id) WHERE closed_at IS NULL DO NOTHING RETURNING id`,
        [workshopId, marketName],
      );
      if (!r.rows[0]) throw soukErrors.alreadyOpen();
      return { id: r.rows[0].id };
    });
  },

  /** She says how many bottles she takes; the oldest bottles she decided to sell go first. */
  async take(producerId: string, dayId: string, input: TakeInput): Promise<{ lines: Array<Group & { requested: number }> }> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      await openDayFor(db, workshopId, dayId);
      const lines = [];
      for (const l of input.lines) {
        if (l.count === 0) continue;
        const r = await db.query<{ id: string }>(
          `SELECT bo.id FROM qatra.bottles bo JOIN qatra.distillation_batches b ON b.id = bo.batch_id
            WHERE b.workshop_id = $1 AND b.product_type = $2 AND bo.volume_ml = $3
              AND b.sale_decision = 'sell' AND bo.status = 'in_stock'
            ORDER BY bo.created_at, bo.id
            LIMIT $4 FOR UPDATE OF bo`,
          [workshopId, l.product_type, l.volume_ml, l.count],
        );
        for (const { id } of r.rows) {
          await db.query("UPDATE qatra.bottles SET status = 'at_souk' WHERE id = $1", [id]);
          await db.query('INSERT INTO qatra.souk_day_bottles (souk_day_id, bottle_id) VALUES ($1, $2)', [dayId, id]);
          await bottles.insertMovement(db, id, 'taken_to_souk');
        }
        lines.push({ product_type: l.product_type, volume_ml: l.volume_ml, requested: l.count, count: r.rows.length });
      }
      return { lines };
    });
  },

  /** End of the day: sold = taken − returned, at the price she charged. */
  async close(producerId: string, dayId: string, input: CloseInput): Promise<{ sold: number; returned: number; total_tnd: number }> {
    const prices = new Map(input.lines.map((l) => [key(l.product_type, l.volume_ml), { ...l, millimes: tndToMillimes(l.price_tnd) }]));
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      await openDayFor(db, workshopId, dayId);
      const out = await db.query<{ bottle_id: string; product_type: string; volume_ml: number }>(
        `SELECT sb.bottle_id, b.product_type, bo.volume_ml
           FROM qatra.souk_day_bottles sb
           JOIN qatra.bottles bo ON bo.id = sb.bottle_id
           JOIN qatra.distillation_batches b ON b.id = bo.batch_id
          WHERE sb.souk_day_id = $1
          ORDER BY sb.taken_at, bo.created_at, bo.id`,
        [dayId],
      );
      const groups = new Map<string, typeof out.rows>();
      for (const row of out.rows) {
        const k = key(row.product_type, row.volume_ml);
        groups.set(k, [...(groups.get(k) ?? []), row]);
      }
      let sold = 0;
      let returned = 0;
      let total = 0;
      for (const [k, rows] of groups) {
        const line = prices.get(k);
        const [p, v] = [rows[0]!.product_type, rows[0]!.volume_ml];
        if (!line) throw soukErrors.missingLine(p, v);
        if (line.returned > rows.length) throw soukErrors.tooManyReturned(p, v);
        const soldRows = rows.slice(0, rows.length - line.returned);
        const backRows = rows.slice(rows.length - line.returned);
        for (const r of soldRows) {
          const s = await db.query<{ id: string }>(
            `INSERT INTO qatra.sales (bottle_id, price_tnd, channel, souk_day_id) VALUES ($1, $2, 'souk', $3) RETURNING id`,
            [r.bottle_id, millimesToTndString(line.millimes), dayId],
          );
          await db.query("UPDATE qatra.bottles SET status = 'sold' WHERE id = $1", [r.bottle_id]);
          await bottles.insertMovement(db, r.bottle_id, 'sold', { saleId: s.rows[0]!.id });
          total += line.millimes;
        }
        for (const r of backRows) {
          await db.query("UPDATE qatra.bottles SET status = 'in_stock' WHERE id = $1", [r.bottle_id]);
          await db.query('UPDATE qatra.souk_day_bottles SET returned = true WHERE souk_day_id = $1 AND bottle_id = $2', [
            dayId,
            r.bottle_id,
          ]);
          await bottles.insertMovement(db, r.bottle_id, 'returned');
        }
        sold += soldRows.length;
        returned += backRows.length;
      }
      await db.query('UPDATE qatra.souk_days SET closed_at = now(), total_tnd = $2 WHERE id = $1', [
        dayId,
        millimesToTndString(total),
      ]);
      return { sold, returned, total_tnd: total / 1000 };
    });
  },
};
