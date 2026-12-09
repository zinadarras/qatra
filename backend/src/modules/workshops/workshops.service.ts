import { z } from 'zod';
import type { Db } from '../../db/pool.js';
import { withProducerTx } from '../../db/tx.js';
import { COOLING_ALERT_MAX_C, COOLING_ALERT_MIN_C, deviceConfig } from '../../domain/cooling.js';
import { Errors } from '../../shared/errors.js';
import { mqttService } from '../mqtt/mqtt.service.js';
import { workshopsRepository as repo, type ProductTypeDto, type WorkshopDetailDto } from './workshops.repository.js';

/** Whole or half degrees; null removes the alert. */
export const WorkshopPatch = z
  .object({
    cooling_alert_c: z
      .number()
      .min(COOLING_ALERT_MIN_C)
      .max(COOLING_ALERT_MAX_C)
      .refine((c) => Number.isInteger(c * 2), 'whole or half degrees')
      .nullable(),
  })
  .strict();
export type WorkshopPatchInput = z.infer<typeof WorkshopPatch>;

export const workshopsService = {
  async current(producerId: string): Promise<WorkshopDetailDto> {
    return withProducerTx(producerId, async (db) => {
      const id = await workshopsService.requireCurrentWorkshopId(db);
      const w = await repo.findById(db, id);
      if (!w) throw Errors.notFound('Workshop');
      return { ...w, product_types: await repo.listProductTypes(db) };
    });
  },

  /** Saves her settings, then sends the alert threshold to each of her still boxes. */
  async update(producerId: string, patch: WorkshopPatchInput): Promise<WorkshopDetailDto> {
    const boxes = await withProducerTx(producerId, async (db) => {
      const id = await workshopsService.requireCurrentWorkshopId(db);
      await repo.setCoolingAlert(db, id, patch.cooling_alert_c);
      return repo.stillBoxes(db, id);
    });
    // After the commit: a box never receives a value that was rolled back.
    for (const box of boxes) mqttService.publishConfig(box, deviceConfig(patch.cooling_alert_c));
    return workshopsService.current(producerId);
  },

  async productTypes(producerId: string): Promise<ProductTypeDto[]> {
    return withProducerTx(producerId, (db) => repo.listProductTypes(db));
  },

  /** For use inside an existing producer transaction. */
  async requireCurrentWorkshopId(db: Db): Promise<string> {
    const id = await repo.currentWorkshopId(db);
    if (!id) throw Errors.notFound('Workshop');
    return id;
  },
};
