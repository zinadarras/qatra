import { pino } from 'pino';
import { env } from '../config/env.js';

export const logger = pino({
  level: env().LOG_LEVEL,
  redact: ['req.headers.authorization', '*.code', '*.session_token', '*.password'],
  ...(env().NODE_ENV === 'development'
    ? { transport: { target: 'pino-pretty', options: { colorize: true } } }
    : {}),
});
