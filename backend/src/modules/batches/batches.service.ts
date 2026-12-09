import { env } from '../../config/env.js';
import type { Db } from '../../db/pool.js';
import { withProducerTx } from '../../db/tx.js';
import { generateBatchCode } from '../../domain/batchCode.js';
import { isTooHot } from '../../domain/cooling.js';
import { isValidIsoDate, todayInTunisia } from '../../domain/dates.js';
import { kgToGrams, WeightInputError } from '../../domain/weight.js';
import { Errors } from '../../shared/errors.js';
import { workshopsRepository } from '../workshops/workshops.repository.js';
import { workshopsService } from '../workshops/workshops.service.js';
import { addWeight, batchErrors, lockForMeasurement } from './batchCore.js';
import { toBatchDto, toMeasurementDto, type BatchDto, type MeasurementDto } from './batches.dto.js';
import { batchesRepository as repo } from './batches.repository.js';
import type { AddMeasurementInput, CreateBatchInput } from './batches.schemas.js';

/** One batch with its readings, and the cooling-water alert of her workshop. */
export type BatchDetailDto = BatchDto & {
  measurements: MeasurementDto[];
  cooling: { alert_c: number | null; too_hot: boolean };
};

const MAX_CODE_ATTEMPTS = 5;

function toGrams(field: string, kg: number): number {
  try {
    return kgToGrams(kg, env().MAX_WEIGHT_KG);
  } catch (e) {
    if (e instanceof WeightInputError) throw Errors.invalidWeight([{ path: field, message: e.message }]);
    throw e;
  }
}

function validateDistilledOn(date: string): void {
  if (!isValidIsoDate(date)) throw Errors.validation([{ path: 'distilled_on', message: 'not a valid date' }]);
  if (date > todayInTunisia()) {
    throw Errors.validation([{ path: 'distilled_on', message: 'date cannot be in the future' }]);
  }
}

async function loadDto(db: Db, workshopId: string, batchId: string): Promise<BatchDto> {
  const row = await repo.findSummary(db, workshopId, batchId);
  if (!row) throw Errors.notFound('Batch');
  return toBatchDto(row);
}

/** Manual (producer-entered) batch operations. Everything runs under the producer's RLS scope. */
export const batchesService = {
  async create(producerId: string, input: CreateBatchInput): Promise<{ batch: BatchDto; created: boolean }> {
    validateDistilledOn(input.distilled_on);
    // Validate every weight before touching the database.
    const flowersG = input.flowers_kg === undefined ? undefined : toGrams('flowers_kg', input.flowers_kg);
    const waterG = input.floral_water_kg === undefined ? undefined : toGrams('floral_water_kg', input.floral_water_kg);

    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const clientRef = input.client_ref ?? null;

      if (clientRef) {
        const existing = await repo.findIdByClientRef(db, workshopId, clientRef);
        if (existing) return { batch: await loadDto(db, workshopId, existing), created: false };
      }

      let batchId: string | null = null;
      for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS && !batchId; attempt++) {
        batchId = await repo.insert(db, {
          workshopId,
          productType: input.product_type,
          batchCode: generateBatchCode(input.distilled_on),
          distilledOn: input.distilled_on,
          origin: 'manual',
          deviceId: null,
          deviceBatchRef: null,
          clientRef,
        });
        if (!batchId && clientRef) {
          // A concurrent request with the same client_ref won the race.
          const existing = await repo.findIdByClientRef(db, workshopId, clientRef);
          if (existing) return { batch: await loadDto(db, workshopId, existing), created: false };
        }
        // otherwise: batch_code collision → retry with a new code
      }
      if (!batchId) throw new Error('could not allocate a unique batch code');

      const manual = { source: 'manual', deviceId: null, deviceMsgId: null, measuredAt: null, timeQuality: 'user_entered' } as const;
      if (flowersG !== undefined) await addWeight(db, workshopId, batchId, { kind: 'flower_weight', grams: flowersG, ...manual });
      if (waterG !== undefined) await addWeight(db, workshopId, batchId, { kind: 'floral_water_weight', grams: waterG, ...manual });

      return { batch: await loadDto(db, workshopId, batchId), created: true };
    });
  },

  /** Add or correct one weight on an existing batch. */
  async addMeasurement(producerId: string, batchId: string, input: AddMeasurementInput): Promise<BatchDto> {
    const grams = toGrams('value_kg', input.value_kg);
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const batch = await lockForMeasurement(db, workshopId, batchId);
      // "Measured at the still rather than declared": a hand-typed value never overrides a box measurement.
      if (batch.origin === 'device') throw batchErrors.measuredBatch();
      await addWeight(db, workshopId, batchId, {
        kind: input.kind,
        grams,
        source: 'manual',
        deviceId: null,
        deviceMsgId: null,
        measuredAt: null,
        timeQuality: 'user_entered',
      });
      return loadDto(db, workshopId, batchId);
    });
  },

  async list(
    producerId: string,
    q: { limit: number; product_type?: CreateBatchInput['product_type'] | undefined; cursor?: string | undefined },
  ): Promise<{ items: BatchDto[]; next_cursor: string | null }> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const rows = await repo.list(db, workshopId, { limit: q.limit + 1, productType: q.product_type, afterId: q.cursor });
      const page = rows.slice(0, q.limit);
      return {
        items: page.map(toBatchDto),
        next_cursor: rows.length > q.limit ? page[page.length - 1]!.id : null,
      };
    });
  },

  async get(producerId: string, batchId: string): Promise<BatchDetailDto> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const batch = await loadDto(db, workshopId, batchId);
      const measurements = (await repo.listMeasurements(db, batchId)).map(toMeasurementDto);
      const alertC = (await workshopsRepository.findById(db, workshopId))?.cooling_alert_c ?? null;
      const temps = measurements.filter((m) => m.kind === 'cooling_water_temp').map((m) => m.value);
      return { ...batch, measurements, cooling: { alert_c: alertC, too_hot: isTooHot(temps, alertC) } };
    });
  },
};
