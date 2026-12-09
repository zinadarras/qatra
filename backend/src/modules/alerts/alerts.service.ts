import type { Db } from '../../db/pool.js';
import { withProducerTx } from '../../db/tx.js';
import { isTooHot } from '../../domain/cooling.js';
import { Errors } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { alertsRepository as repo, type AlertDto } from './alerts.repository.js';

export const alertsService = {
  /**
   * Called by ingestion for every NEW cooling-water reading (system context,
   * same transaction). Raises the batch's alert the first time a reading
   * reaches the workshop's threshold. No threshold, no alert.
   */
  async onCoolingReading(db: Db, workshopId: string, batchId: string, valueC: string): Promise<void> {
    const threshold = await repo.thresholdOf(db, workshopId);
    if (!isTooHot([Number(valueC)], threshold)) return;
    const raised = await repo.raise(db, { workshopId, batchId, kind: 'cooling_too_hot', valueC, thresholdC: threshold! });
    if (raised) logger.info({ workshopId, batchId, valueC, threshold }, 'cooling-water alert raised');
  },

  async list(producerId: string): Promise<AlertDto[]> {
    return withProducerTx(producerId, (db) => repo.list(db));
  },

  async markSeen(producerId: string, id: string): Promise<void> {
    const ok = await withProducerTx(producerId, (db) => repo.markSeen(db, id));
    if (!ok) throw Errors.notFound('Alert');
  },
};
