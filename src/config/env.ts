import { z } from 'zod';

const envSchema = z.object({
  EXPO_PUBLIC_APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  EXPO_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  EXPO_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  EXPO_PUBLIC_AUTH_POLICY: z
    .enum(['open_registration', 'university_restricted'])
    .default('open_registration'),
});

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Parses and validates public client environment variables.
 * Never place service_role keys or secrets in EXPO_PUBLIC_* variables.
 */
export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  return envSchema.parse({
    EXPO_PUBLIC_APP_ENV: raw.EXPO_PUBLIC_APP_ENV || undefined,
    EXPO_PUBLIC_SUPABASE_URL: raw.EXPO_PUBLIC_SUPABASE_URL || undefined,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: raw.EXPO_PUBLIC_SUPABASE_ANON_KEY || undefined,
    EXPO_PUBLIC_AUTH_POLICY: raw.EXPO_PUBLIC_AUTH_POLICY || undefined,
  });
}

export const env: AppEnv = parseEnv({
  EXPO_PUBLIC_APP_ENV: process.env.EXPO_PUBLIC_APP_ENV,
  EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  EXPO_PUBLIC_AUTH_POLICY: process.env.EXPO_PUBLIC_AUTH_POLICY,
});
