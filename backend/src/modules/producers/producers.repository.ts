import type { Db } from '../../db/pool.js';

export interface WorkshopDto {
  id: string;
  name: string;
  public_locality: string | null;
}

export interface MeDto {
  producer: { id: string; display_name: string; locale: string };
  workshops: WorkshopDto[];
}

/** All queries run inside withProducerTx: RLS restricts them to the caller. */
export const producersRepository = {
  async me(db: Db, producerId: string): Promise<MeDto | null> {
    const p = await db.query(
      'SELECT id, display_name, locale FROM qatra.producers WHERE id = $1',
      [producerId],
    );
    if (!p.rows[0]) return null;
    const w = await db.query(
      `SELECT id, name, public_locality FROM qatra.workshops
        WHERE producer_id = $1 ORDER BY created_at, id`,
      [producerId],
    );
    return { producer: p.rows[0], workshops: w.rows };
  },
};
