import { Router } from 'express';
import { requireSession } from '../../middleware/auth.js';
import { parse } from '../../middleware/validate.js';
import { authOf } from '../../shared/authContext.js';
import { Errors } from '../../shared/errors.js';
import { OrderIdParam, OrderStatusBody, ordersService } from './orders.service.js';

export function ordersRouter(): Router {
  const r = Router();
  r.get('/orders', requireSession, async (req, res) => {
    res.json(await ordersService.list(authOf(req).producerId));
  });
  r.post('/orders/:id/status', requireSession, async (req, res) => {
    const p = OrderIdParam.safeParse(req.params);
    if (!p.success) throw Errors.notFound('Order');
    res.json(await ordersService.setStatus(authOf(req).producerId, p.data.id, parse(OrderStatusBody, req.body).status));
  });
  return r;
}
