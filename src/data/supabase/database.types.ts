// Hosted Supabase project types (generated 2026-12-02). Single source of truth.
export { type HostedDatabase as Database, type Json } from './hosted.types';
import type { HostedDatabase } from './hosted.types';
export type Tables<T extends keyof HostedDatabase['public']['Tables']> = HostedDatabase['public']['Tables'][T]['Row'];
export type TablesInsert<T extends keyof HostedDatabase['public']['Tables']> = HostedDatabase['public']['Tables'][T]['Insert'];
export type TablesUpdate<T extends keyof HostedDatabase['public']['Tables']> = HostedDatabase['public']['Tables'][T]['Update'];
export type Views<T extends keyof HostedDatabase['public']['Views']> = HostedDatabase['public']['Views'][T]['Row'];
