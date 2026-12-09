import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8090),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z.string().default(''),
  /** Address of the app as buyers reach it: bottle QR codes point to <PUBLIC_APP_URL>/#/p/<token>. */
  PUBLIC_APP_URL: z.string().url().default('http://localhost:5000'),
  /** Pre-orders accepted per client IP and window from the public bottle page (anti-spam). */
  PUBLIC_ORDER_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  PUBLIC_ORDER_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().positive().default(60),

  DATABASE_URL: z.string().min(1),

  ACCESS_CODE_PEPPER: z.string().min(32, 'ACCESS_CODE_PEPPER must be at least 32 characters'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  ACCESS_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
  ACCESS_RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),

  MAX_WEIGHT_KG: z.coerce.number().positive().default(1000),

  MQTT_ENABLED: bool.default(false),
  MQTT_URL: z.string().default('mqtt://localhost:1883'),
  MQTT_USERNAME: z.string().optional(),
  MQTT_PASSWORD: z.string().optional(),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;

/** Validated environment. Fails fast at startup with a readable message. */
export function env(): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  cached = parsed.data;
  return cached;
}

/** Test helper: forget the cached env so a test can change process.env. */
export function resetEnvCache(): void {
  cached = undefined;
}
