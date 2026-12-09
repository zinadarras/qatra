import { Router } from 'express';
import { requireSession } from '../../middleware/auth.js';
import { authOf } from '../../shared/authContext.js';
import { parse } from '../../middleware/validate.js';
import { WorkshopPatch, workshopsService } from './workshops.service.js';

export function workshopsRouter(): Router {
  const r = Router();
  r.get('/workshops/current', requireSession, async (req, res) => {
    res.json(await workshopsService.current(authOf(req).producerId));
  });
  r.patch('/workshops/current', requireSession, async (req, res) => {
    res.json(await workshopsService.update(authOf(req).producerId, parse(WorkshopPatch, req.body)));
  });
  r.get('/product-types', requireSession, async (req, res) => {
    res.json({ items: await workshopsService.productTypes(authOf(req).producerId) });
  });
  return r;
}
