import type { Db } from '../../db/pool.js';

export interface ProductTypeDto {
  code: 'zhar' | 'ward' | 'atarchia';
  name_ar: string;
  name_fr: string;
}

export interface WorkshopDetailDto {
  id: string;
  name: string;
  public_locality: string | null;
  /** cooling-water alert threshold in °C; null = no alert */
  cooling_alert_c: number | null;
  created_at: string;
  product_types: ProductTypeDto[];
}

export const workshopsRepository = {
  async listProductTypes(db: Db): Promise<ProductTypeDto[]> {
    const r = await db.query('SELECT code, name_ar, name_fr FROM qatra.product_types ORDER BY sort_order');
    return r.rows;
  },

  /** The producer's workshop. Phase 1 assumes one workshop per producer (ARCHITECTURE A3). */
  async currentWorkshopId(db: Db): Promise<string | null> {
    const r = await db.query<{ id: string }>(
      `SELECT id FROM qatra.workshops
        WHERE producer_id = qatra.current_producer_id()
        ORDER BY created_at, id LIMIT 1`,
    );
    return r.rows[0]?.id ?? null;
  },

  async findById(db: Db, workshopId: string): Promise<Omit<WorkshopDetailDto, 'product_types'> | null> {
    const r = await db.query(
      `SELECT id, name, public_locality, cooling_alert_c, created_at FROM qatra.workshops WHERE id = $1`,
      [workshopId],
    );
    const w = r.rows[0];
    return w ? { ...w, cooling_alert_c: w.cooling_alert_c === null ? null : Number(w.cooling_alert_c) } : null;
  },

  async setCoolingAlert(db: Db, workshopId: string, alertC: number | null): Promise<void> {
    await db.query('UPDATE qatra.workshops SET cooling_alert_c = $2 WHERE id = $1', [workshopId, alertC]);
  },

  /** MQTT usernames of the workshop's still boxes (they receive its settings). */
  async stillBoxes(db: Db, workshopId: string): Promise<string[]> {
    const r = await db.query<{ mqtt_username: string }>(
      `SELECT mqtt_username FROM qatra.devices WHERE workshop_id = $1 AND kind = 'still_box' ORDER BY mqtt_username`,
      [workshopId],
    );
    return r.rows.map((d) => d.mqtt_username);
  },
};
