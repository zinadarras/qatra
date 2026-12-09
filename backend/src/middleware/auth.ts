import type { RequestHandler } from 'express';
import { accessService } from '../modules/access/access.service.js';
import { Errors } from '../shared/errors.js';

/** Requires `Authorization: Bearer <session token>`; sets req.auth. */
export const requireSession: RequestHandler = async (req, _res, next) => {
  const header = req.get('authorization') ?? '';
  const match = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(header);
  if (!match) throw Errors.unauthenticated();
  const auth = await accessService.authenticate(match[1]!);
  if (!auth) throw Errors.unauthenticated();
  req.auth = auth;
  next();
};
