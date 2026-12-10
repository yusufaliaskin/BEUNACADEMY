import { useMemo } from 'react';
import { SupabaseMfaRepository, type MfaRepository } from '../data/mfaRepository';

/** Screen-facing access to the MFA repository; the UI never talks to Supabase directly. */
export function useMfaRepository(): MfaRepository {
  return useMemo(() => new SupabaseMfaRepository(), []);
}
