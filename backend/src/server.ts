import './config/loadEnv.js';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { closePool } from './db/pool.js';
import { mqttService } from './modules/mqtt/mqtt.service.js';
import { logger } from './shared/logger.js';

const server = createApp().listen(env().PORT, () => {
  logger.info({ port: env().PORT }, 'QATRA backend listening');
});
mqttService.start();

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Shutting down');
  server.close();
  await mqttService.stop();
  await closePool();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
