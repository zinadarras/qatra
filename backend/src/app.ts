import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { accessRouter } from './modules/access/access.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { batchesRouter } from './modules/batches/batches.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { stockRouter } from './modules/stock/stock.routes.js';
import { producersRouter } from './modules/producers/producers.routes.js';
import { workshopsRouter } from './modules/workshops/workshops.routes.js';
import { alertsRouter } from './modules/alerts/alerts.routes.js';
import { devicesRouter } from './modules/devices/devices.routes.js';
import { orchardRouter } from './modules/orchard/orchard.routes.js';
import { bottlingRouter } from './modules/bottling/bottling.routes.js';
import { ordersRouter } from './modules/orders/orders.routes.js';
import { publicRouter } from './modules/public/public.routes.js';
import { soukRouter } from './modules/souk/souk.routes.js';
import { marketRouter } from './modules/market/market.routes.js';
import { shopRouter } from './modules/shop/shop.routes.js';

/** Builds the Express app without listening, so tests can drive it with supertest. */
export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind one reverse proxy in production: needed for correct client IPs in rate limiting.
  app.set('trust proxy', 1);
  app.use(helmet());
  const origins = env().CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  app.use(cors({ origin: origins.length ? origins : false }));
  app.use(express.json({ limit: '256kb' }));

  const api = express.Router();
  api.use(healthRouter);
  api.use(accessRouter());
  api.use(producersRouter());
  api.use(workshopsRouter());
  api.use(alertsRouter());
  api.use(devicesRouter());
  api.use(orchardRouter());
  api.use(batchesRouter());
  api.use(dashboardRouter());
  api.use(stockRouter());
  api.use(bottlingRouter());
  api.use(soukRouter());
  api.use(ordersRouter());
  api.use(marketRouter());
  api.use(shopRouter());
  api.use(publicRouter());
  app.use('/api/v1', api);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
