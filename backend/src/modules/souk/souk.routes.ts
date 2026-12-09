import { Router, type Request } from 'express';
import { requireSession } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { authOf } from '../../shared/authContext.js';
import { Errors } from '../../shared/errors.js';
import { CloseBody, OpenSoukBody, SoukIdParam, TakeBody } from './souk.schemas.js';
import { earningsService } from './earnings.service.js';
import { soukService } from './souk.service.js';

function dayId(req: Request): string {
  const r = SoukIdParam.safeParse(req.params);
  if (!r.success) throw Errors.notFound('Souk day');
  return r.data.id;
}

export function soukRouter(): Router {
  const r = Router();
  r.get('/souk', requireSession, async (req, res) => {
    res.json(await soukService.overview(authOf(req).producerId));
  });
  r.post('/souk', requireSession, async (req, res) => {
    res.status(201).json(await soukService.open(authOf(req).producerId, parse(OpenSoukBody, req.body).market_name));
  });
  r.post('/souk/:id/take', requireSession, async (req, res) => {
    const id = dayId(req);
    res.json(await soukService.take(authOf(req).producerId, id, parse(TakeBody, req.body)));
  });
  r.post('/souk/:id/close', requireSession, async (req, res) => {
    const id = dayId(req);
    res.json(await soukService.close(authOf(req).producerId, id, parse(CloseBody, req.body)));
  });
  r.get('/earnings', requireSession, async (req, res) => {
    res.json(await earningsService.get(authOf(req).producerId));
  });
  return r;
}
