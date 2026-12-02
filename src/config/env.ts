import { z } from 'zod';

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Hostnames allowed to use plain http during local development only. */
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Minimal, dependency-free base64url decoder (JWT payload inspection only).
 * Returns an empty string for malformed input instead of throwing.
 */
function decodeBase64Url(segment: string): string {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const paddingLength = normalized.length % 4;
  const padded = paddingLength === 0 ? normalized : normalized + '='.repeat(4 - paddingLength);

  let accumulator = 0;
  let bits = 0;
  let output = '';

  for (let i = 0; i < padded.length; i += 1) {
    const char = padded.charAt(i);
    if (char === '=') break;
    const index = BASE64_ALPHABET.indexOf(char);
    if (index < 0) return '';
    accumulator = (accumulator << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output += String.fromCharCode((accumulator >> bits) & 0xff);
    }
  }

  return output;
}

/** Reads the `role` claim of a JWT-shaped value without verifying the signature. */
function readJwtRole(value: string): string | null {
  const parts = value.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const payload = JSON.parse(decodeBase64Url(parts[1])) as { role?: unknown };
    return typeof payload.role === 'string' ? payload.role : null;
  } catch {
    return null;
  }
}

/**
 * Detects privileged Supabase credentials that must never reach the client bundle
 * (docs/master/00_MASTER_DIREKTIF_V10.md §5.7). Values are never logged.
 */
export function isPrivilegedSupabaseKey(value: string | null | undefined): boolean {
  const key = value?.trim();
  if (!key) return false;

  const lower = key.toLowerCase();
  if (lower.startsWith('sb_secret_')) return true;
  // Personal/management access tokens.
  if (lower.startsWith('sbp_')) return true;
  if (lower === 'service_role' || lower.includes('service_role')) return true;

  const role = readJwtRole(key);
  return role === 'service_role' || role === 'supabase_admin' || role === 'postgres';
}

export type SupabasePublicKeyKind = 'publishable' | 'anon' | 'opaque' | 'privileged';

/**
 * Classifies a client key. `null` means "absent". Privileged keys are reported
 * explicitly so callers can reject them instead of treating them as valid.
 */
export function classifySupabasePublicKey(
  value: string | null | undefined,
): SupabasePublicKeyKind | null {
  const key = value?.trim();
  if (!key) return null;
  if (isPrivilegedSupabaseKey(key)) return 'privileged';
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return 'publishable';
  if (readJwtRole(key) === 'anon') return 'anon';
  return 'opaque';
}

export type AppEnvName = 'development' | 'staging' | 'production';

/**
 * Accepts https URLs only. Plain http is tolerated exclusively for loopback hosts
 * while `EXPO_PUBLIC_APP_ENV=development` (local Supabase CLI workflows).
 */
export function isSecureSupabaseUrl(
  value: string | null | undefined,
  appEnv: AppEnvName = 'production',
): boolean {
  const candidate = value?.trim();
  if (!candidate) return false;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return false;
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) return false;
  if (parsed.protocol === 'https:') return true;
  if (parsed.protocol !== 'http:') return false;
  return appEnv === 'development' && LOOPBACK_HOSTNAMES.has(parsed.hostname);
}

export function usableSupabaseKeyKind(
  key: string,
  url: string,
  appEnv: AppEnvName,
): 'publishable' | 'anon' | null {
  if (!isSecureSupabaseUrl(url, appEnv)) return null;
  const kind = classifySupabasePublicKey(key);
  if (kind === 'publishable') return kind;
  return kind === 'anon' && appEnv === 'development' &&
    LOOPBACK_HOSTNAMES.has(new URL(url).hostname) ? kind : null;
}

const trimmedOptionalString = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}, z.string().min(1).optional());

const publicClientKeySchema = trimmedOptionalString.refine(
  (key) => !isPrivilegedSupabaseKey(key),
  {
    message:
      'Privileged Supabase keys (sb_secret_*, sbp_*, JWT role=service_role) must never be exposed through EXPO_PUBLIC_* variables.',
  },
).refine((key) => !key || classifySupabasePublicKey(key) !== 'opaque', {
  message: 'Supabase client keys must use the publishable or legacy anon key format.',
});

const envSchema = z
  .object({
    EXPO_PUBLIC_APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
    EXPO_PUBLIC_SUPABASE_URL: trimmedOptionalString.pipe(z.string().url().optional()),
    EXPO_PUBLIC_SUPABASE_ANON_KEY: publicClientKeySchema,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publicClientKeySchema,
    EXPO_PUBLIC_AUTH_POLICY: z
      .enum(['open_registration', 'university_restricted'])
      .default('open_registration'),
  })
  .superRefine((value, ctx) => {
    const url = value.EXPO_PUBLIC_SUPABASE_URL;
    if (url && !isSecureSupabaseUrl(url, value.EXPO_PUBLIC_APP_ENV)) {
      ctx.addIssue({
        code: 'custom',
        path: ['EXPO_PUBLIC_SUPABASE_URL'],
        message:
          'Supabase URL must use https. Plain http is allowed only for localhost during development.',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Normalizes raw values: trims whitespace and applies the publishable → anon key
 * fallback so downstream code only has to read `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
 */
function toSchemaInput(raw: Record<string, string | undefined>) {
  return {
    EXPO_PUBLIC_APP_ENV: raw.EXPO_PUBLIC_APP_ENV?.trim() || undefined,
    EXPO_PUBLIC_SUPABASE_URL: raw.EXPO_PUBLIC_SUPABASE_URL?.trim() || undefined,
    EXPO_PUBLIC_SUPABASE_ANON_KEY:
      raw.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
      raw.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
      undefined,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      raw.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || undefined,
    EXPO_PUBLIC_AUTH_POLICY: raw.EXPO_PUBLIC_AUTH_POLICY?.trim() || undefined,
  };
}

/**
 * Parses and validates public client environment variables.
 * Never place service_role/secret keys or secrets in EXPO_PUBLIC_* variables.
 * Throws for malformed or privileged values so misconfiguration fails loudly.
 */
export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  return envSchema.parse(toSchemaInput(raw));
}

function readProcessEnv(): Record<string, string | undefined> {
  return {
    EXPO_PUBLIC_APP_ENV: process.env.EXPO_PUBLIC_APP_ENV,
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    EXPO_PUBLIC_AUTH_POLICY: process.env.EXPO_PUBLIC_AUTH_POLICY,
  };
}

/**
 * Runtime view of the validated environment.
 *
 * `parseEnv` stays strict, but the app-wide constant degrades to an unconfigured
 * environment when validation fails (privileged key, insecure URL, malformed
 * value). This prevents a secret from ever being used and lets the client layer
 * surface a typed AppError instead of crashing at import time.
 */
function createRuntimeEnv(): AppEnv {
  const source = readProcessEnv();
  const parsed = envSchema.safeParse(toSchemaInput(source));
  if (parsed.success) return parsed.data;

  const appEnv = envSchema.shape.EXPO_PUBLIC_APP_ENV.safeParse(source.EXPO_PUBLIC_APP_ENV);
  return {
    EXPO_PUBLIC_APP_ENV: appEnv.success ? appEnv.data : 'development',
    EXPO_PUBLIC_SUPABASE_URL: undefined,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: undefined,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined,
    EXPO_PUBLIC_AUTH_POLICY: 'open_registration',
  };
}

export const env: AppEnv = createRuntimeEnv();

export interface SupabasePublicConfig {
  readonly url: string;
  readonly key: string;
  readonly keyKind: 'publishable' | 'anon';
}

/**
 * Resolves the usable public Supabase configuration, or `null` when it is absent,
 * insecure, or privileged. Keeps connect-time validation in one place.
 */
export function resolveSupabasePublicConfig(
  source: Pick<
    AppEnv,
    | 'EXPO_PUBLIC_APP_ENV'
    | 'EXPO_PUBLIC_SUPABASE_URL'
    | 'EXPO_PUBLIC_SUPABASE_ANON_KEY'
    | 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'
  > = env,
): SupabasePublicConfig | null {
  const url = source.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const key = source.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    source.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !key) return null;

  const keyKind = usableSupabaseKeyKind(key, url, source.EXPO_PUBLIC_APP_ENV);
  if (!keyKind) return null;

  return { url, key, keyKind };
}

/** Derived flag: true only when the build has a usable public Supabase config. */
export function isSupabaseConfigured(
  source: Pick<
    AppEnv,
    | 'EXPO_PUBLIC_APP_ENV'
    | 'EXPO_PUBLIC_SUPABASE_URL'
    | 'EXPO_PUBLIC_SUPABASE_ANON_KEY'
    | 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'
  > = env,
): boolean {
  return resolveSupabasePublicConfig(source) !== null;
}
