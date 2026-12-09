import { z } from 'zod';
import { ACCESS_CODE_PATTERN } from '../../domain/accessCode.js';

export const EnterWorkshopBody = z.object({
  // Typed on the keypad, or decoded by the app from the personal QR card.
  code: z.string().regex(ACCESS_CODE_PATTERN, 'code must be exactly 8 digits'),
});
