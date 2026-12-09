import { Router } from 'express';
import { requireSession } from '../../middleware/auth.js';
import { authOf } from '../../shared/authContext.js';
import { producersService } from './producers.service.js';

export function producersRouter(): Router {
  const r = Router();
  r.get('/me', requireSession, async (req, res) => {
    res.json(await producersService.me(authOf(req).producerId));
  });
  return r;
}
