import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireSession } from '../../middleware/auth.js';
import { authOf } from '../../shared/authContext.js';
import { Errors } from '../../shared/errors.js';
import { devicesService } from './devices.service.js';

const DeviceIdParam = z.object({ id: z.uuid() });

/** A malformed id is "not found", same as another producer's box: no existence oracle. */
function deviceId(req: Request): string {
  const r = DeviceIdParam.safeParse(req.params);
  if (!r.success) throw Errors.notFound('Device');
  return r.data.id;
}

export function devicesRouter(): Router {
  const r = Router();
  r.get('/devices', requireSession, async (req, res) => {
    res.json({ items: await devicesService.list(authOf(req).producerId) });
  });
  r.post('/devices/:id/tare', requireSession, async (req, res) => {
    res.status(202).json(await devicesService.tare(authOf(req).producerId, deviceId(req)));
  });
  r.get('/devices/:id/tares', requireSession, async (req, res) => {
    res.json({ items: await devicesService.tareHistory(authOf(req).producerId, deviceId(req)) });
  });
  return r;
}
