import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { Database } from '@/data/supabase/database.types';
import type { UserRole } from '@/contracts/models';
import { isValidEmail, normalizeRole } from '@/features/auth/domain/accountValidation';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';

export type AccountStatus = 'active' | 'invited' | 'suspended' | 'disabled';

export interface AdminUserSummary {
  readonly id: string;
  readonly email: string | null;
  readonly displayName: string | null;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly role: UserRole;
  readonly accountStatus: AccountStatus;
  readonly createdAt: string;
  readonly enrollmentCount: number;
}

export interface AdminUserDetail {
  readonly id: string;
  readonly email: string | null;
  readonly role: UserRole;
  readonly accountStatus: AccountStatus;
  readonly lastSignInAt: string | null;
  readonly enrollments: number;
  readonly completedLessons: number;
  readonly quizAttempts: number;
  readonly finalAttempts: number;
  readonly ownedCourses: number;
  readonly assignedCourses: number;
}

type LooseClient = SupabaseClient<Database> & {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

function parseStatus(value: unknown): AccountStatus {
  return value === 'invited' || value === 'suspended' || value === 'disabled' ? value : 'active';
}

export class AdminUsersRepository {
  constructor(private readonly clientOverride?: SupabaseClient<Database>) {}

  private resolveClient(): Result<LooseClient> {
    if (this.clientOverride) return ok(this.clientOverride as LooseClient);
    const result = getSupabaseClient();
    return result.ok ? ok(result.data as LooseClient) : err(result.error);
  }

  async listUsers(input: {
    readonly search?: string;
    readonly role?: UserRole | null;
    readonly status?: AccountStatus | null;
    readonly limit?: number;
    readonly offset?: number;
  }): Promise<Result<readonly AdminUserSummary[]>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await client.data.rpc('admin_list_users', {
      p_search: input.search?.trim() || null,
      p_role: input.role ?? null,
      p_status: input.status ?? null,
      p_limit: input.limit ?? 50,
      p_offset: input.offset ?? 0,
    });
    if (error) return err(mapSupabaseError(error));
    if (!Array.isArray(data)) {
      return err(
        new AppError({
          code: 'UNKNOWN',
          messageKey: 'studio.userListInvalid',
          safeMessage: 'Kullanıcı listesi okunamadı.',
          retryable: true,
          causeCode: 'INVALID_USER_LIST_PAYLOAD',
        }),
      );
    }
    const rows = data;
    return ok(rows.map((raw) => {
      const row = raw as Record<string, unknown>;
      return {
        id: String(row.id),
        email: typeof row.email === 'string' ? row.email : null,
        displayName: typeof row.display_name === 'string' ? row.display_name : null,
        firstName: typeof row.first_name === 'string' ? row.first_name : null,
        lastName: typeof row.last_name === 'string' ? row.last_name : null,
        role: normalizeRole(typeof row.role === 'string' ? row.role : null),
        accountStatus: parseStatus(row.account_status),
        createdAt: String(row.created_at ?? ''),
        enrollmentCount: Number(row.enrollment_count ?? 0),
      };
    }));
  }

  async getUserDetail(profileId: string): Promise<Result<AdminUserDetail>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await client.data.rpc('admin_user_detail', { p_profile_id: profileId });
    if (error) return err(mapSupabaseError(error));
    if (!data || typeof data !== 'object') return err(mapSupabaseError({ code: 'NOT_FOUND' }));
    const payload = data as Record<string, unknown>;
    if (!payload.profile || typeof payload.profile !== 'object') {
      return err(
        new AppError({
          code: 'NOT_FOUND',
          messageKey: 'studio.userNotFound',
          safeMessage: 'Kullanıcı bulunamadı.',
          retryable: false,
          causeCode: 'USER_PROFILE_MISSING',
        }),
      );
    }
    const profile = payload.profile as Record<string, unknown>;
    return ok({
      id: String(profile.id ?? profileId),
      email: typeof payload.email === 'string' ? payload.email : null,
      role: normalizeRole(typeof profile.role === 'string' ? profile.role : null),
      accountStatus: parseStatus(profile.account_status),
      lastSignInAt: typeof payload.last_sign_in_at === 'string' ? payload.last_sign_in_at : null,
      enrollments: Number(payload.enrollments ?? 0),
      completedLessons: Number(payload.completed_lessons ?? 0),
      quizAttempts: Number(payload.quiz_attempts ?? 0),
      finalAttempts: Number(payload.final_attempts ?? 0),
      ownedCourses: Number(payload.owned_courses ?? 0),
      assignedCourses: Number(payload.assigned_courses ?? 0),
    });
  }

  async setAccountStatus(profileId: string, status: AccountStatus): Promise<Result<boolean>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await client.data.rpc('admin_set_account_status', {
      p_profile_id: profileId,
      p_status: status,
    });
    if (error) return err(mapSupabaseError(error));
    return ok(Boolean(data));
  }

  async revokeInstructor(profileId: string): Promise<Result<string>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await client.data.rpc('admin_revoke_instructor', { p_profile_id: profileId });
    if (error) return err(mapSupabaseError(error));
    return ok(String(data ?? 'unknown'));
  }

  async promoteInstructor(email: string): Promise<Result<string>> {
    const normalized = email.trim().toLowerCase();
    if (!isValidEmail(normalized)) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'auth.invalidEmail',
          safeMessage: 'Geçerli bir e-posta adresi girin.',
        }),
      );
    }
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await client.data.rpc('admin_promote_instructor', { p_email: normalized });
    if (error) return err(mapSupabaseError(error));
    return ok(String(data ?? 'unknown'));
  }
}
