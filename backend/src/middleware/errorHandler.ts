import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, Errors } from '../shared/errors.js';
import { logger } from '../shared/logger.js';

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(Errors.notFound('Route'));
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let appErr: AppError;
  if (err instanceof AppError) {
    appErr = err;
  } else if (err instanceof ZodError) {
    appErr = Errors.validation(err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  } else if (err?.type === 'entity.parse.failed') {
    appErr = Errors.validation([{ path: '', message: 'Malformed JSON body' }]);
  } else {
    logger.error({ err, path: req.path }, 'Unhandled error');
    appErr = new AppError(500, 'INTERNAL_ERROR', 'err_generic', 'Something went wrong');
  }
  res.status(appErr.status).json({
    error: {
      code: appErr.code,
      voice_key: appErr.voiceKey,
      message: appErr.message,
      ...(appErr.details !== undefined ? { details: appErr.details } : {}),
    },
  });
};
