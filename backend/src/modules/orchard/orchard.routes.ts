import { Router } from 'express';
import { z } from 'zod';
import { requireSession } from '../../middleware/auth.js';
import { authOf } from '../../shared/authContext.js';
import { Errors } from '../../shared/errors.js';
import { orchardService } from './orchard.service.js';

const SensorIdParam = z.object({ id: z.uuid() });

export function orchardRouter(): Router {
  const r = Router();
  r.get('/orchard', requireSession, async (req, res) => {
    res.json({ items: await orchardService.list(authOf(req).producerId) });
  });
  r.get('/orchard/:id/readings', requireSession, async (req, res) => {
    const p = SensorIdParam.safeParse(req.params);
    if (!p.success) throw Errors.notFound('Sensor'); // malformed id = not found, no existence oracle
    res.json({ items: await orchardService.readings(authOf(req).producerId, p.data.id) });
  });
  return r;
}
