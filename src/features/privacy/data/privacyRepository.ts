import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/services/supabase/client';
import { AppError } from '@/contracts/errors';

export interface PrivacyPreferences {
  readonly analyticsOptIn: boolean;
  readonly marketingOptIn: boolean;
}

export interface PrivacyRequest {
  readonly id: string;
  readonly requestType: 'export' | 'deletion' | 'access';
  readonly status: 'pending' | 'in_review' | 'completed' | 'rejected';
  readonly createdAt: string;
}

function client(): SupabaseClient | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient) : null;
}

export async function getPrivacyPreferences(userId: string): Promise<PrivacyPreferences> {
  const c = client();
  if (!c) return { analyticsOptIn: false, marketingOptIn: false };
  const { data, error } = await c.from('user_privacy_preferences').select('*').eq('profile_id', userId).maybeSingle();
  if (error) throw error;
  return { analyticsOptIn: data?.analytics_opt_in ?? false, marketingOptIn: data?.marketing_opt_in ?? false };
}

export async function updatePrivacyPreferences(userId: string, input: Partial<PrivacyPreferences>): Promise<PrivacyPreferences> {
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  const { data, error } = await c.from('user_privacy_preferences').upsert({
    profile_id: userId,
    analytics_opt_in: input.analyticsOptIn ?? false,
    marketing_opt_in: input.marketingOptIn ?? false,
    updated_at: new Date().toISOString(),
  }).select('*').single();
  if (error) throw error;
  return { analyticsOptIn: data.analytics_opt_in, marketingOptIn: data.marketing_opt_in };
}

export async function listPrivacyRequests(userId: string): Promise<PrivacyRequest[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await c.from('privacy_requests').select('id,user_id,request_type,status,created_at')
    .eq('user_id', userId).order('created_at', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as { id: string; request_type: string; status: string; created_at: string }[]).map((row) => ({
    id: row.id, requestType: row.request_type as PrivacyRequest['requestType'],
    status: row.status as PrivacyRequest['status'], createdAt: row.created_at,
  }));
}

export async function createPrivacyRequest(
  userId: string, requestType: PrivacyRequest['requestType'], details = '',
): Promise<void> {
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  const { error } = await c.from('privacy_requests').insert({ user_id: userId, request_type: requestType, details });
  if (error) throw error;
}

function exportIncomplete(table: string, causeCode?: string): AppError {
  return new AppError({
    code: 'UNKNOWN', messageKey: 'privacy.exportIncomplete',
    safeMessage: 'Verileriniz eksiksiz okunamadı; dışa aktarma oluşturulmadı. Lütfen tekrar deneyin.',
    retryable: true, causeCode, details: { table },
  });
}

async function readTable(table: string, userId: string, column = 'profile_id'): Promise<unknown[]> {
  const result = getSupabaseClient();
  if (!result.ok) throw exportIncomplete(table, 'SUPABASE_UNAVAILABLE');
  const scoped = result.data as unknown as SupabaseClient;
  const { data, error } = await scoped.from(table).select('*').eq(column, userId);
  if (error) throw exportIncomplete(table, typeof error.code === 'string' ? error.code : undefined);
  return (data ?? []) as unknown[];
}

export async function exportAccountData(userId: string, email: string | null): Promise<string> {
  const [
    profile, settings, enrollments, courseProgress, lessonProgress, notes, bookmarks,
    highlights, studyPlans, studySessions, quizAttempts, support, privacyRequests,
    legalAcceptances, searchHistory,
  ] = await Promise.all([
    readTable('profiles', userId, 'id'),
    readTable('user_settings', userId, 'profile_id'),
    readTable('enrollments', userId),
    readTable('course_progress', userId),
    readTable('lesson_progress', userId),
    readTable('learning_notes', userId),
    readTable('lesson_bookmarks', userId),
    readTable('lesson_highlights', userId),
    readTable('study_plans', userId),
    readTable('study_sessions', userId),
    readTable('quiz_attempts', userId),
    readTable('support_requests', userId, 'user_id'),
    readTable('privacy_requests', userId, 'user_id'),
    readTable('user_legal_acceptances', userId, 'user_id'),
    readTable('search_history', userId),
  ]);
  const payload = {
    exportedAt: new Date().toISOString(),
    account: { id: userId, email },
    profile,
    settings,
    enrollments,
    courseProgress,
    lessonProgress,
    notes,
    bookmarks,
    highlights,
    studyPlans,
    studySessions,
    quizAttempts,
    supportRequests: support,
    privacyRequests,
    legalAcceptances,
    searchHistory,
  };
  const json = `${JSON.stringify(payload, null, 2)}\n`;
  const fileName = `beun-account-export-${new Date().toISOString().slice(0, 10)}.json`;
  if (Platform.OS === 'web') {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
    return fileName;
  }
  const directory = new Directory(Paths.cache, 'exports');
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  const file = new File(directory, fileName);
  file.write(json);
  return file.uri;
}
