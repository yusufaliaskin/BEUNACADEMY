import { useContext } from 'react';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import type { AppError } from '@/contracts/errors';
import type { OperationId } from '@/contracts/models';
import { SupabaseAssessmentRepository } from '@/features/assessment/data/supabaseAssessmentRepository';
import { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { SupabaseLearningRepository } from '@/features/learning/data/supabaseLearningRepository';

let defaultCatalogRepo: SupabaseCatalogRepository | null = null;
let defaultLearningRepo: SupabaseLearningRepository | null = null;
let defaultAssessmentRepo: SupabaseAssessmentRepository | null = null;

export function getDefaultLearningCatalogRepo(): SupabaseCatalogRepository {
  if (!defaultCatalogRepo) {
    defaultCatalogRepo = new SupabaseCatalogRepository();
  }
  return defaultCatalogRepo;
}

export function getDefaultLearningRepo(): SupabaseLearningRepository {
  if (!defaultLearningRepo) {
    defaultLearningRepo = new SupabaseLearningRepository();
  }
  return defaultLearningRepo;
}

export function getDefaultAssessmentRepo(): SupabaseAssessmentRepository {
  if (!defaultAssessmentRepo) {
    defaultAssessmentRepo = new SupabaseAssessmentRepository();
  }
  return defaultAssessmentRepo;
}

let f4OpCounter = 0;

/** Generates a unique operation identifier for F4 idempotent mutations. */
export function createLearningOpId(prefix: string): OperationId {
  f4OpCounter += 1;
  return `${prefix}:${Date.now()}:${f4OpCounter}`;
}

export function isNetworkOrPendingError(error: AppError | null | undefined): boolean {
  if (!error) return false;
  return error.code === 'NETWORK' || error.code === 'PENDING';
}

export function formatMediaTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Reads the bottom safe-area inset safely even in unit tests rendered without SafeAreaProvider. */
export function useSafeBottomInset(): number {
  const insets = useContext(SafeAreaInsetsContext);
  return insets?.bottom ?? 0;
}
