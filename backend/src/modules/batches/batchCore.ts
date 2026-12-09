import type { Db } from '../../db/pool.js';
import { computeRatio, RATIO_FORMULA_VERSION } from '../../domain/ratio.js';
import { gramsToKgString, kgStringToGrams } from '../../domain/weight.js';
import { AppError, Errors } from '../../shared/errors.js';
import {
  batchesRepository as repo,
  type BatchRow,
  type MeasurementKind,
  type MeasurementSource,
  type TimeQuality,
} from './batches.repository.js';

/**
 * The single place where measurements enter a batch and the ratio is
 * calculated. Called by the manual REST API (producer context) and by device
 * ingestion (MQTT / BLE relay / collection point, system context), so there is
 * ONE batch system whatever the source.
 */

export interface WeightInput {
  kind: Extract<MeasurementKind, 'flower_weight' | 'floral_water_weight'>;
  grams: number;
  source: MeasurementSource;
  deviceId: string | null;
  deviceMsgId: string | null;
  measuredAt: Date | null;
  timeQuality: TimeQuality;
}

export const batchErrors = {
  locked: () =>
    new AppError(409, 'BATCH_LOCKED', 'err_batch_locked', 'Bottles exist for this batch: its measurements are locked'),
  cancelled: () => new AppError(409, 'BATCH_CANCELLED', 'err_batch_cancelled', 'This batch was cancelled'),
  measuredBatch: () =>
    new AppError(
      409,
      'MEASURED_BATCH',
      'err_measured_batch',
      'This batch was measured by the still box; its weights cannot be replaced by hand',
    ),
};

/** Lock the batch row and check it can still receive measurements. */
export async function lockForMeasurement(db: Db, workshopId: string, batchId: string): Promise<BatchRow> {
  if (!(await repo.lock(db, workshopId, batchId))) throw Errors.notFound('Batch');
  const batch = await repo.findSummary(db, workshopId, batchId);
  if (!batch) throw Errors.notFound('Batch');
  if (batch.status === 'cancelled') throw batchErrors.cancelled();
  // Traceability: once bottles carry this batch's record, the record is frozen.
  if (await repo.hasBottles(db, batchId)) throw batchErrors.locked();
  return batch;
}

/** Add one weight (superseding the previous one of the same kind) and recalculate. */
export async function addWeight(
  db: Db,
  workshopId: string,
  batchId: string,
  w: WeightInput,
): Promise<'inserted' | 'duplicate'> {
  const outcome = await repo.insertMeasurement(db, {
    batchId,
    kind: w.kind,
    value: gramsToKgString(w.grams),
    unit: 'kg',
    source: w.source,
    deviceId: w.deviceId,
    deviceMsgId: w.deviceMsgId,
    measuredAt: w.measuredAt,
    timeQuality: w.timeQuality,
  });
  if (outcome === 'inserted') await recalculate(db, workshopId, batchId);
  return outcome;
}

/** Ratio = floral water / flowers, only when both current weights exist. */
export async function recalculate(db: Db, workshopId: string, batchId: string): Promise<void> {
  const b = await repo.findSummary(db, workshopId, batchId);
  if (!b) throw Errors.notFound('Batch');
  if (b.flowers_kg !== null && b.floral_water_kg !== null) {
    const value = computeRatio(kgStringToGrams(b.floral_water_kg), kgStringToGrams(b.flowers_kg));
    await repo.setRatio(db, batchId, { value, formulaVersion: RATIO_FORMULA_VERSION });
  } else {
    await repo.setRatio(db, batchId, null);
  }
}
