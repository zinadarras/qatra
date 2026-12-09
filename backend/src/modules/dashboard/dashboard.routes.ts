import { Router } from 'express';
import { requireSession } from '../../middleware/auth.js';
import { authOf } from '../../shared/authContext.js';
import { dashboardService } from './dashboard.service.js';

export function dashboardRouter(): Router {
  const r = Router();
  r.get('/dashboard', requireSession, async (req, res) => {
    res.json(await dashboardService.get(authOf(req).producerId));
  });
  return r;
}
