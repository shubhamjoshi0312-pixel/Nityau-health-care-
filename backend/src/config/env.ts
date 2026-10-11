import dotenv from 'dotenv';
import { z } from 'zod';

// Load environment variables from .env file
dotenv.config();

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().default(4000),
    HOST: z.string().default('0.0.0.0'),
    DATABASE_URL: z.string().default('postgresql://postgres:postgres@localhost:5432/nityaayu_dev?schema=public'),
    REDIS_URL: z.string().default('redis://localhost:6379'),
    JWT_ACCESS_SECRET: z.string().min(32).default('nityaayu_dev_access_secret_do_not_use_in_production_min_32_chars'),
    JWT_REFRESH_SECRET: z.string().min(32).default('nityaayu_dev_refresh_secret_do_not_use_in_production_min_32_chars'),
    OTP_HMAC_SECRET: z.string().min(32).default('nityaayu_dev_otp_hmac_secret_do_not_use_in_production_min_32_chars'),
    JWT_ACCESS_EXPIRY: z.string().default('15m'),
    JWT_REFRESH_EXPIRY: z.string().default('7d'),
    OTP_EXPIRY_SECONDS: z.coerce.number().default(300),
    OTP_MAX_ATTEMPTS: z.coerce.number().default(3),
    OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().default(60),
    CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:8080'),
    SMS_PROVIDER_MODE: z.enum(['mock', 'real']).default('mock'),
  })
  .superRefine((data, ctx) => {
    // CRITICAL SECURITY ENFORCEMENT:
    // When running in production mode, default placeholder secrets and mock SMS modes are strictly forbidden.
    if (data.NODE_ENV === 'production') {
      const devSubstring = 'do_not_use_in_production';

      if (data.JWT_ACCESS_SECRET.includes(devSubstring)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'Production requires an explicit, cryptographically random JWT_ACCESS_SECRET.',
        });
      }

      if (data.JWT_REFRESH_SECRET.includes(devSubstring)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_REFRESH_SECRET'],
          message: 'Production requires an explicit, cryptographically random JWT_REFRESH_SECRET.',
        });
      }

      if (data.OTP_HMAC_SECRET.includes(devSubstring)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OTP_HMAC_SECRET'],
          message: 'Production requires an explicit, cryptographically random OTP_HMAC_SECRET.',
        });
      }

      if (data.SMS_PROVIDER_MODE === 'mock') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SMS_PROVIDER_MODE'],
          message: 'Production cannot run with SMS_PROVIDER_MODE="mock". Must configure authorized telecom provider.',
        });
      }

      if (data.CORS_ORIGINS.includes('localhost')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGINS'],
          message: 'Production CORS_ORIGINS must not permit localhost origins.',
        });
      }
    }
  });

const parseResult = envSchema.safeParse(process.env);

if (!parseResult.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid backend environment configuration:', parseResult.error.format());
  process.exit(1);
}

export const env = parseResult.data;
