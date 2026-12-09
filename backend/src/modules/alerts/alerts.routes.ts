import { Router } from 'express';
import { z } from 'zod';
import { requireSession } from '../../middleware/auth.js';
import { authOf } from '../../shared/authContext.js';
import { Errors } from '../../shared/errors.js';
import { alertsService } from './alerts.service.js';

const AlertIdParam = z.object({ id: z.uuid() });

export function alertsRouter(): Router {
  const r = Router();
  r.get('/alerts', requireSession, async (req, res) => {
    res.json({ items: await alertsService.list(authOf(req).producerId) });
  });
  r.post('/alerts/:id/seen', requireSession, async (req, res) => {
    const p = AlertIdParam.safeParse(req.params);
    if (!p.success) throw Errors.notFound('Alert'); // malformed id = not found, no existence oracle
    await alertsService.markSeen(authOf(req).producerId, p.data.id);
    res.status(204).end();
  });
  return r;
}
