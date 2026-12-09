/**
 * Application error carrying an HTTP status, a stable machine code and a
 * `voiceKey`: the app maps it to a pictogram + Tunisian voice message, so
 * producers never need to read an error text.
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly voiceKey: string,
    message?: string,
    readonly details?: unknown,
  ) {
    super(message ?? code);
    this.name = 'AppError';
  }
}

export const Errors = {
  validation: (details: unknown) =>
    new AppError(400, 'VALIDATION_FAILED', 'err_invalid_input', 'Invalid input', details),
  invalidWeight: (details?: unknown) =>
    new AppError(400, 'INVALID_WEIGHT', 'err_invalid_weight', 'Invalid weight', details),
  unauthenticated: () =>
    new AppError(401, 'UNAUTHENTICATED', 'err_access_needed', 'Authentication required'),
  accessDenied: () =>
    new AppError(401, 'ACCESS_DENIED', 'err_wrong_code', 'Code not recognised'),
  tooManyAttempts: () =>
    new AppError(429, 'TOO_MANY_ATTEMPTS', 'err_wait_and_retry', 'Too many attempts, try later'),
  notFound: (what = 'Resource') =>
    new AppError(404, 'NOT_FOUND', 'err_not_found', `${what} not found`),
  conflict: (code: string, voiceKey: string, message: string) =>
    new AppError(409, code, voiceKey, message),
};
