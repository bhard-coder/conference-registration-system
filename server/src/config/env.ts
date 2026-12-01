import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

export function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
    JWT_EXPIRES_IN: z.string().min(1).default('8h'),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
    RESERVATION_HOLD_MINUTES: z.coerce.number().int().positive().default(30),
    EXPIRY_CRON_SCHEDULE: z.string().min(1).default('* * * * *'),
    APP_TIMEZONE: z
      .string()
      .default('UTC')
      .refine(isValidIanaTimezone, 'APP_TIMEZONE must be a valid IANA timezone'),
    SEED_ORGANIZER_NAME: z.string().trim().min(1).default('Conference Organizer'),
    SEED_ORGANIZER_EMAIL: z.string().trim().email().optional(),
    SEED_ORGANIZER_PASSWORD: z.string().min(8).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (data.JWT_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_SECRET'],
          message: 'JWT_SECRET must be at least 32 characters in production',
        });
      }
      if (!data.SEED_ORGANIZER_EMAIL || !data.SEED_ORGANIZER_PASSWORD) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SEED_ORGANIZER_EMAIL'],
          message: 'SEED_ORGANIZER_EMAIL and SEED_ORGANIZER_PASSWORD are required in production',
        });
      }
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = loadEnv();
  }
  return cachedEnv;
}
