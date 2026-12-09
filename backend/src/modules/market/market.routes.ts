import { Router } from 'express';
import { requireSession } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { authOf } from '../../shared/authContext.js';
import { marketService, PriceReportBody, PriceSuggestionQuery, ProductQuery } from './market.service.js';

export function marketRouter(): Router {
  const r = Router();
  /** "Where to sell": souk prices, public prices, search trends, advice and calendar for one product. */
  r.get('/where-to-sell', requireSession, async (req, res) => {
    const { product } = parse(ProductQuery, req.query);
    res.json(await marketService.whereToSell(authOf(req).producerId, product));
  });
  /** §2.6 price suggestion: ?product=zhar, or ?batch=<id> (adds +5 % when the batch is concentrated). */
  r.get('/price-suggestion', requireSession, async (req, res) => {
    res.json(await marketService.priceSuggestion(authOf(req).producerId, parse(PriceSuggestionQuery, req.query)));
  });
  /** "I saw the price at the souk". */
  r.post('/market-prices', requireSession, async (req, res) => {
    res.status(201).json(await marketService.reportPrice(authOf(req).producerId, parse(PriceReportBody, req.body)));
  });
  return r;
}
