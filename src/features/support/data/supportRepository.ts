import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, isAppError, type AppErrorCode } from '@/contracts/errors';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';

export type SupportCategory = 'technical' | 'feature' | 'account' | 'content' | 'other';
export type SupportStatus = 'open' | 'in_review' | 'answered' | 'resolved' | 'closed';

export interface SupportRequest {
  readonly id: string;
  readonly userId: string;
  readonly category: SupportCategory;
  readonly subject: string;
  readonly description: string;
  readonly status: SupportStatus;
  readonly adminResponse: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

type SupportRow = {
  id: string; user_id: string; category: string; subject: string; description: string;
  status: string; admin_response: string | null; created_at: string; updated_at: string;
};

type SupportDb = { public: { Tables: { support_requests: {
  Row: SupportRow;
  Insert: { user_id: string; category: string; subject: string; description: string };
  Update: Partial<{ status: string; admin_response: string | null; updated_at: string }>;
  Relationships: [];
} }; Views: Record<never, never>; Functions: {
  api_submit_support_request: {
    Args: { p_request_key: string; p_category: string; p_subject: string; p_description: string };
    Returns: unknown;
  };
} } };

type PostgrestLikeError = {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
};

type SupportSubmissionJson = {
  id: string;
  status: string;
  requestKey: string | null;
  createdAt: string;
  duplicate?: boolean;
};

const SUPPORT_SUBMIT_ERRORS: Record<string, { code: AppErrorCode; messageKey: string; safeMessage: string }> = {
  AUTH_REQUIRED: {
    code: 'AUTH_REQUIRED',
    messageKey: 'support.sessionExpired',
    safeMessage: 'Oturumunuz sona erdi. Lütfen yeniden giriş yapın.',
  },
  ACCOUNT_INACTIVE: {
    code: 'FORBIDDEN',
    messageKey: 'support.accountInactive',
    safeMessage: 'Hesabınız etkin değil. Destek talebi oluşturmak için yöneticiyle iletişime geçin.',
  },
  INVALID_REQUEST_KEY: {
    code: 'VALIDATION',
    messageKey: 'support.invalidRequestKey',
    safeMessage: 'Talep anahtarı geçersiz. Lütfen formu yeniden gönderin.',
  },
  INVALID_CATEGORY: {
    code: 'VALIDATION',
    messageKey: 'support.invalidCategory',
    safeMessage: 'Geçersiz destek kategorisi seçildi.',
  },
  INVALID_SUBJECT: {
    code: 'VALIDATION',
    messageKey: 'support.invalidSubject',
    safeMessage: 'Konu 3-160 karakter arasında olmalı.',
  },
  INVALID_DESCRIPTION: {
    code: 'VALIDATION',
    messageKey: 'support.invalidDescription',
    safeMessage: 'Açıklama 10-4000 karakter arasında olmalı.',
  },
  SUPPORT_REQUEST_KEY_CONFLICT: {
    code: 'CONFLICT',
    messageKey: 'support.requestKeyConflict',
    safeMessage: 'Bu talep daha önce farklı içerikle kaydedildi. Taleplerim listesini kontrol edin.',
  },
};

function mapSupportSubmitError(raw: unknown): AppError {
  if (isAppError(raw)) return raw;
  const error = (raw ?? {}) as PostgrestLikeError;
  const message = String(error.message ?? '');
  for (const [token, mapped] of Object.entries(SUPPORT_SUBMIT_ERRORS)) {
    if (message.includes(token) || error.code === token) {
      return new AppError({ ...mapped, retryable: false, causeCode: token });
    }
  }
  if (error.code === '28000') return new AppError({ ...SUPPORT_SUBMIT_ERRORS.AUTH_REQUIRED!, retryable: false, causeCode: '28000' });
  if (error.code === '42501') return new AppError({ ...SUPPORT_SUBMIT_ERRORS.ACCOUNT_INACTIVE!, retryable: false, causeCode: '42501' });
  return mapSupabaseError(raw);
}

/**
 * Transitional branch: migration 0055 (`api_submit_support_request`) ships with the
 * pending hosted batch. Until it is applied, PostgREST answers PGRST202/42883 and the
 * legacy direct insert keeps submission working, without the server-side idempotency key.
 */
function isSupportRpcMissing(error: PostgrestLikeError): boolean {
  if (error.code === 'PGRST202' || error.code === '42883') return true;
  const message = String(error.message ?? '');
  return /api_submit_support_request/i.test(message) && /(could not find|does not exist|not exist)/i.test(message);
}

function mapSubmission(
  submission: SupportSubmissionJson,
  userId: string,
  input: { category: SupportCategory; subject: string; description: string },
): SupportRequest {
  return {
    id: submission.id,
    userId,
    category: input.category,
    subject: input.subject.trim(),
    description: input.description.trim(),
    status: submission.status as SupportStatus,
    adminResponse: null,
    createdAt: submission.createdAt,
    updatedAt: submission.createdAt,
  };
}

function client(): SupabaseClient<SupportDb> | null {
  const result = getSupabaseClient();
  return result.ok ? (result.data as unknown as SupabaseClient<SupportDb>) : null;
}

export async function listSupportStudentNames(userIds: readonly string[]): Promise<Record<string, string>> {
  const c = client() as unknown as SupabaseClient | null;
  if (!c || userIds.length === 0) return {};
  const ids = [...new Set(userIds)];
  const { data, error } = await c.from('profiles').select('id,display_name,username').in('id', ids);
  if (error) return {};
  const rows = (data ?? []) as { id: string; display_name: string | null; username: string | null }[];
  return Object.fromEntries(rows.map((row) => [row.id, row.display_name ?? row.username ?? row.id.slice(0, 8)]));
}

function mapRow(row: SupportRow): SupportRequest {
  return {
    id: row.id, userId: row.user_id, category: row.category as SupportCategory, subject: row.subject,
    description: row.description, status: row.status as SupportStatus,
    adminResponse: row.admin_response, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

export async function listMySupportRequests(userId: string): Promise<SupportRequest[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await c.from('support_requests').select('*').eq('user_id', userId).order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map(mapRow);
}

export async function createSupportRequest(
  userId: string,
  input: { category: SupportCategory; subject: string; description: string },
  requestKey: string,
): Promise<SupportRequest> {
  if (!requestKey.trim()) {
    throw new AppError({ ...SUPPORT_SUBMIT_ERRORS.INVALID_REQUEST_KEY!, retryable: false, causeCode: 'INVALID_REQUEST_KEY' });
  }
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');

  const { data, error } = await c.rpc('api_submit_support_request', {
    p_request_key: requestKey,
    p_category: input.category,
    p_subject: input.subject.trim(),
    p_description: input.description.trim(),
  });

  if (!error) {
    const submission = data as SupportSubmissionJson | null;
    if (!submission?.id) {
      throw new AppError({
        code: 'UNKNOWN', messageKey: 'support.submitFailed',
        safeMessage: 'Talep oluşturulamadı. Lütfen tekrar deneyin.', retryable: true,
      });
    }
    return mapSubmission(submission, userId, input);
  }

  if (!isSupportRpcMissing(error as PostgrestLikeError)) {
    throw mapSupportSubmitError(error);
  }

  // Transitional legacy path (see isSupportRpcMissing): the hosted batch without 0055
  // rejects the RPC, so fall back to the pre-idempotency direct insert once more.
  const legacy = await c
    .from('support_requests')
    .insert({ user_id: userId, category: input.category, subject: input.subject.trim(), description: input.description.trim() })
    .select('*')
    .single();
  if (legacy.error) throw mapSupportSubmitError(legacy.error);
  return mapRow(legacy.data);
}

export async function listAllSupportRequests(): Promise<SupportRequest[]> {
  const c = client();
  if (!c) return [];
  const { data, error } = await c.from('support_requests').select('*').order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []).map(mapRow);
}

export async function updateSupportRequest(
  id: string,
  input: { status?: SupportStatus; adminResponse?: string | null },
): Promise<void> {
  const c = client();
  if (!c) throw new Error('SUPABASE_UNAVAILABLE');
  const { error } = await c
    .from('support_requests')
    .update({
      ...(input.status ? { status: input.status } : {}),
      ...(input.adminResponse !== undefined ? { admin_response: input.adminResponse } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) throw error;
}
