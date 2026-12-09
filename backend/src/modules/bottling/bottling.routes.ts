import { Router, type Request } from 'express';
import { requireSession } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { authOf } from '../../shared/authContext.js';
import { Errors } from '../../shared/errors.js';
import { BatchIdParam } from '../batches/batches.schemas.js';
import { BottleBody, DecisionBody } from './bottling.schemas.js';
import { bottlingService } from './bottling.service.js';

function batchId(req: Request): string {
  const r = BatchIdParam.safeParse(req.params);
  if (!r.success) throw Errors.notFound('Batch');
  return r.data.id;
}

export function bottlingRouter(): Router {
  const r = Router();
  r.post('/batches/:id/decision', requireSession, async (req, res) => {
    const id = batchId(req);
    res.json(await bottlingService.decide(authOf(req).producerId, id, parse(DecisionBody, req.body)));
  });
  r.post('/batches/:id/bottles', requireSession, async (req, res) => {
    const id = batchId(req);
    res.status(201).json(await bottlingService.bottle(authOf(req).producerId, id, parse(BottleBody, req.body)));
  });
  r.get('/batches/:id/bottles', requireSession, async (req, res) => {
    res.json(await bottlingService.list(authOf(req).producerId, batchId(req)));
  });
  return r;
}
