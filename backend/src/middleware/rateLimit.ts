import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { Errors } from '../shared/errors.js';

/**
 * Limits FAILED access attempts per client IP (successful entries do not
 * count, so a producer who types her code right is never blocked).
 * In-memory store: fine for one backend instance; use a shared store if scaled out.
 */
export function accessRateLimiter() {
  const { ACCESS_RATE_LIMIT_MAX, ACCESS_RATE_LIMIT_WINDOW_MINUTES } = env();
  return rateLimit({
    windowMs: ACCESS_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
    limit: ACCESS_RATE_LIMIT_MAX,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(Errors.tooManyAttempts()),
  });
}
