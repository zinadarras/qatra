import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../../config/env.js';
import { requireSession } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { authOf } from '../../shared/authContext.js';
import { Errors } from '../../shared/errors.js';
import { OfferBody, OfferIdParam, OfferPatch, ShopOrderBody, ShopQuery, shopService } from './shop.service.js';

function offerId(req: Request): string {
  const r = OfferIdParam.safeParse(req.params);
  if (!r.success) throw Errors.notFound('Offer');
  return r.data.id;
}

export function shopRouter(): Router {
  const r = Router();
  const { PUBLIC_ORDER_RATE_LIMIT_MAX, PUBLIC_ORDER_RATE_LIMIT_WINDOW_MINUTES } = env();
  const orderLimiter = rateLimit({
    windowMs: PUBLIC_ORDER_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
    limit: PUBLIC_ORDER_RATE_LIMIT_MAX,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(Errors.tooManyAttempts()),
  });

  // Her shop (session).
  r.get('/shop/offers', requireSession, async (req, res) => {
    res.json(await shopService.listOffers(authOf(req).producerId));
  });
  r.post('/shop/offers', requireSession, async (req, res) => {
    res.status(201).json(await shopService.createOffer(authOf(req).producerId, parse(OfferBody, req.body)));
  });
  r.patch('/shop/offers/:id', requireSession, async (req, res) => {
    const id = offerId(req);
    res.json(await shopService.updateOffer(authOf(req).producerId, id, parse(OfferPatch, req.body)));
  });

  // Public shop (no session): catalogue, order (pay on pickup), tracking.
  r.get('/public/shop', async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await shopService.catalogue(parse(ShopQuery, req.query).product));
  });
  r.post('/public/shop/orders', orderLimiter, async (req, res) => {
    res.status(201).json(await shopService.order(parse(ShopOrderBody, req.body)));
  });
  r.get('/public/orders/:code', async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await shopService.track(String(req.params.code)));
  });
  return r;
}
