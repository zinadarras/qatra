import { z } from 'zod';
import { CALIBRATION } from '../../config/calibration.js';

export const DecisionBody = z.object({ decision: z.enum(['sell', 'keep']) }).strict();
export type DecisionInput = z.infer<typeof DecisionBody>;

const sizes = CALIBRATION.bottleSizesMl.map(String) as [string, ...string[]];

export const BottleBody = z
  .object({
    count: z.number().int().min(1).max(200),
    volume_ml: z.number().int().refine((v) => sizes.includes(String(v)), { message: `one of ${sizes.join(', ')}` }),
  })
  .strict();
export type BottleInput = z.infer<typeof BottleBody>;
