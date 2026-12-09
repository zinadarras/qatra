import { z } from 'zod';
import { CALIBRATION } from '../../config/calibration.js';
import { PRODUCT_TYPES } from '../../domain/productTypes.js';

const volume = z.number().int().refine((v) => (CALIBRATION.bottleSizesMl as readonly number[]).includes(v), {
  message: `one of ${CALIBRATION.bottleSizesMl.join(', ')}`,
});
const product = z.enum(PRODUCT_TYPES);

export const OpenSoukBody = z.object({ market_name: z.string().trim().min(2).max(80) }).strict();

export const TakeBody = z
  .object({
    lines: z
      .array(z.object({ product_type: product, volume_ml: volume, count: z.number().int().min(0).max(500) }).strict())
      .min(1)
      .max(20),
  })
  .strict();

export const CloseBody = z
  .object({
    lines: z
      .array(
        z
          .object({
            product_type: product,
            volume_ml: volume,
            returned: z.number().int().min(0).max(500),
            /** price of ONE bottle, TND */
            price_tnd: z.number().positive().max(10000),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();

export const SoukIdParam = z.object({ id: z.string().uuid() });

export type TakeInput = z.infer<typeof TakeBody>;
export type CloseInput = z.infer<typeof CloseBody>;
