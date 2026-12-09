import type { Request } from 'express';
import { Errors } from './errors.js';

export interface AuthContext {
  producerId: string;
  sessionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

/** The authenticated producer of this request; throws 401 if absent. */
export function authOf(req: Request): AuthContext {
  if (!req.auth) throw Errors.unauthenticated();
  return req.auth;
}
