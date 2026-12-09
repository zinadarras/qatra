import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../../config/env.js';
import { parse } from '../../middleware/validate.js';
import { Errors } from '../../shared/errors.js';
import { PreorderBody, publicService } from './public.service.js';

/** No session: anyone holding the bottle's QR can read its page and pre-order. */
export function publicRouter(): Router {
  const r = Router();
  const { PUBLIC_ORDER_RATE_LIMIT_MAX, PUBLIC_ORDER_RATE_LIMIT_WINDOW_MINUTES } = env();
  const orderLimiter = rateLimit({
    windowMs: PUBLIC_ORDER_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
    limit: PUBLIC_ORDER_RATE_LIMIT_MAX,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(Errors.tooManyAttempts()),
  });

  r.get('/public/bottles/:token', async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await publicService.bottle(String(req.params.token)));
  });
  r.post('/public/bottles/:token/preorders', orderLimiter, async (req, res) => {
    res.status(201).json(await publicService.preorder(String(req.params.token), parse(PreorderBody, req.body)));
  });
  return r;
}
