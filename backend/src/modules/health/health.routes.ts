import { Router } from 'express';
import { getPool } from '../../db/pool.js';
import { mqttStatus } from '../mqtt/mqtt.status.js';

export const healthRouter = Router();

healthRouter.get('/health', async (_req, res) => {
  let db: 'up' | 'down' = 'down';
  try {
    await getPool().query('SELECT 1');
    db = 'up';
  } catch {
    db = 'down';
  }
  const mqtt = mqttStatus();
  res.status(db === 'up' ? 200 : 503).json({ status: db === 'up' ? 'ok' : 'degraded', db, mqtt });
});
