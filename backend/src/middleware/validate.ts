import type { z } from 'zod';
import { Errors } from '../shared/errors.js';

/** Parse untrusted input with a zod schema; throws a 400 AppError on failure. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw Errors.validation(
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return result.data;
}
