import { Router, type Request } from 'express';
import { requireSession } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { authOf } from '../../shared/authContext.js';
import { Errors } from '../../shared/errors.js';
import { AddMeasurementBody, BatchIdParam, CreateBatchBody, ListBatchesQuery } from './batches.schemas.js';
import { batchesService } from './batches.service.js';

/** A malformed id is reported as "not found", same as another producer's batch: no existence oracle. */
function batchId(req: Request): string {
  const r = BatchIdParam.safeParse(req.params);
  if (!r.success) throw Errors.notFound('Batch');
  return r.data.id;
}

export function batchesRouter(): Router {
  const r = Router();

  r.post('/batches', requireSession, async (req, res) => {
    const { batch, created } = await batchesService.create(authOf(req).producerId, parse(CreateBatchBody, req.body));
    res.status(created ? 201 : 200).json(batch);
  });

  r.get('/batches', requireSession, async (req, res) => {
    res.json(await batchesService.list(authOf(req).producerId, parse(ListBatchesQuery, req.query)));
  });

  r.get('/batches/:id', requireSession, async (req, res) => {
    res.json(await batchesService.get(authOf(req).producerId, batchId(req)));
  });

  r.post('/batches/:id/measurements', requireSession, async (req, res) => {
    const id = batchId(req);
    res.json(await batchesService.addMeasurement(authOf(req).producerId, id, parse(AddMeasurementBody, req.body)));
  });

  return r;
}
