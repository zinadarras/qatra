import { CALIBRATION } from '../../config/calibration.js';
import { env } from '../../config/env.js';
import type { Db } from '../../db/pool.js';
import { withProducerTx } from '../../db/tx.js';
import { generateBottleCode, generatePublicToken } from '../../domain/bottleCode.js';
import { numericToMillimes } from '../../domain/money.js';
import { AppError, Errors } from '../../shared/errors.js';
import { toBatchDto, type BatchDto } from '../batches/batches.dto.js';
import { batchesRepository as batches, type BatchRow } from '../batches/batches.repository.js';
import { workshopsService } from '../workshops/workshops.service.js';
import { bottlingRepository as repo, type BottleRow } from './bottling.repository.js';
import type { BottleInput, DecisionInput } from './bottling.schemas.js';

export const sellingErrors = {
  notComplete: () =>
    new AppError(409, 'BATCH_NOT_COMPLETE', 'err_batch_not_complete', 'Both weights are needed first'),
  bottlesOut: () =>
    new AppError(409, 'BOTTLES_OUT', 'err_bottles_out', 'Some bottles of this batch are already out or sold'),
  notEnoughWater: (availableMl: number) =>
    new AppError(409, 'NOT_ENOUGH_WATER', 'err_not_enough_water', 'Not enough floral water for these bottles', {
      available_ml: availableMl,
    }),
};

export interface BottleDto {
  id: string;
  bottle_code: string;
  volume_ml: number;
  status: BottleRow['status'];
  /** what the QR on the label encodes */
  public_url: string;
  scans: number;
  created_at: string;
}

/** The app's web build routes with `#/` (works on any static server, no rewrite rules). */
export function publicUrl(token: string): string {
  return `${env().PUBLIC_APP_URL.replace(/\/+$/, '')}/#/p/${token}`;
}

const toBottleDto = (b: BottleRow): BottleDto => ({
  id: b.id,
  bottle_code: b.bottle_code,
  volume_ml: b.volume_ml,
  status: b.status,
  public_url: publicUrl(b.public_token),
  scans: b.scans,
  created_at: b.created_at.toISOString(),
});

/** Lock the batch and load it; 404 for another producer's batch (RLS hides it). */
async function lockedBatch(db: Db, workshopId: string, batchId: string): Promise<BatchRow> {
  if (!(await batches.lock(db, workshopId, batchId))) throw Errors.notFound('Batch');
  const b = await batches.findSummary(db, workshopId, batchId);
  if (!b) throw Errors.notFound('Batch');
  return b;
}

/** Floral water still free for new bottles, in ml (uncalibrated tolerance, see CALIBRATION). */
export function availableMl(floralWaterKg: string, bottledMl: number): number {
  const grams = numericToMillimes(floralWaterKg); // kg with 3 decimals → grams, same arithmetic
  return Math.max(0, Math.floor((grams * CALIBRATION.bottlingMlPerKgMax) / 1000) - bottledMl);
}

export const bottlingService = {
  /** « نبيع » or « نخلّي »: only the producer decides whether her water is sold. */
  async decide(producerId: string, batchId: string, input: DecisionInput): Promise<BatchDto> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const b = await lockedBatch(db, workshopId, batchId);
      if (b.status !== 'complete') throw sellingErrors.notComplete();
      if (input.decision === 'keep' && (await repo.countOutOfStock(db, batchId)) > 0) throw sellingErrors.bottlesOut();
      await repo.setDecision(db, batchId, input.decision);
      return toBatchDto((await batches.findSummary(db, workshopId, batchId))!);
    });
  },

  /** Create labelled bottles for a complete batch; each gets a printed code and a secret QR address. */
  async bottle(producerId: string, batchId: string, input: BottleInput): Promise<BottleDto[]> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const b = await lockedBatch(db, workshopId, batchId);
      if (b.status !== 'complete' || b.floral_water_kg === null) throw sellingErrors.notComplete();
      const free = availableMl(b.floral_water_kg, await repo.bottledMl(db, batchId));
      if (input.count * input.volume_ml > free) throw sellingErrors.notEnoughWater(free);

      for (let i = 0; i < input.count; i++) {
        let id: string | null = null;
        for (let attempt = 0; attempt < 10 && !id; attempt++) {
          id = await repo.insertBottle(db, batchId, generateBottleCode(), input.volume_ml);
        }
        if (!id) throw new Error('could not allocate a unique bottle code');
        await repo.insertQr(db, id, generatePublicToken());
        await repo.insertMovement(db, id, 'bottled');
      }
      return (await repo.listForBatch(db, batchId)).map(toBottleDto);
    });
  },

  async list(producerId: string, batchId: string): Promise<{ bottles: BottleDto[]; available_ml: number | null }> {
    return withProducerTx(producerId, async (db) => {
      const workshopId = await workshopsService.requireCurrentWorkshopId(db);
      const b = await batches.findSummary(db, workshopId, batchId);
      if (!b) throw Errors.notFound('Batch');
      const rows = await repo.listForBatch(db, batchId);
      const used = rows.reduce((s, r) => s + r.volume_ml, 0);
      return {
        bottles: rows.map(toBottleDto),
        available_ml: b.status === 'complete' && b.floral_water_kg !== null ? availableMl(b.floral_water_kg, used) : null,
      };
    });
  },
};
