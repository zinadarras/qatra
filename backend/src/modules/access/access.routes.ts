import { Router } from 'express';
import { requireSession } from '../../middleware/auth.js';
import { accessRateLimiter } from '../../middleware/rateLimit.js';
import { accessController } from './access.controller.js';

export function accessRouter(): Router {
  const r = Router();
  r.post('/access', accessRateLimiter(), accessController.enter);
  r.post('/access/logout', requireSession, accessController.logout);
  return r;
}
