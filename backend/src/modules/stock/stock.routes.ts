import { Router } from 'express';
import { requireSession } from '../../middleware/auth.js';
import { authOf } from '../../shared/authContext.js';
import { stockService } from './stock.service.js';

export function stockRouter(): Router {
  const r = Router();
  r.get('/stock', requireSession, async (req, res) => {
    res.json(await stockService.overview(authOf(req).producerId));
  });
  return r;
}
