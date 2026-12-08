import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { Database } from '@/data/supabase/database.types';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';
import { normalizeRole } from '@/features/auth/domain/accountValidation';
import type { UserRole } from '@/contracts/models';

export interface InstructorDirectoryEntry {
  readonly id: string;
  readonly email: string | null;
  readonly displayName: string | null;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly instructorTitle: string | null;
  readonly expertise: string | null;
  readonly bio: string | null;
  readonly role: UserRole;
  readonly accountStatus: 'active' | 'invited' | 'suspended' | 'disabled';
  readonly courseCount: number;
}

export interface InstructorInvitationEntry {
  readonly id: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly title: string | null;
  readonly status: 'pending' | 'accepted' | 'revoked' | 'expired';
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface CreateInstructorInvitationInput {
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly title?: string | null;
  readonly expertise?: string | null;
  readonly bio?: string | null;
}

type LooseRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
type LooseClient = SupabaseClient<Database> & {
  rpc: LooseRpc;
  functions: { invoke(fn: string, options: { body: Record<string, unknown> }): PromiseLike<{ data: unknown; error: unknown }> };
  from(table: string): {
    select(columns?: string): {
      order(column: string, options?: { ascending?: boolean }): PromiseLike<{ data: unknown; error: unknown }>;
    };
    insert(values: Record<string, unknown>): {
      select(columns?: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
    };
    update(values: Record<string, unknown>): {
      eq(column: string, value: unknown): PromiseLike<{ data: unknown; error: unknown }>;
    };
  };
};

const denied = () => new AppError({
  code: 'FORBIDDEN',
  messageKey: 'studio.adminRequired',
  safeMessage: 'Bu işlem yalnızca yetkili yöneticilere açıktır.',
});

function toEntry(row: Record<string, unknown>): InstructorDirectoryEntry {
  const status = String(row.account_status ?? 'active');
  return {
    id: String(row.id),
    email: typeof row.email === 'string' ? row.email : null,
    displayName: typeof row.display_name === 'string' ? row.display_name : null,
    firstName: typeof row.first_name === 'string' ? row.first_name : null,
    lastName: typeof row.last_name === 'string' ? row.last_name : null,
    instructorTitle: typeof row.instructor_title === 'string' ? row.instructor_title : null,
    expertise: typeof row.expertise === 'string' ? row.expertise : null,
    bio: typeof row.bio === 'string' ? row.bio : null,
    role: normalizeRole(typeof row.role === 'string' ? row.role : null),
    accountStatus: status === 'invited' || status === 'suspended' || status === 'disabled' ? status : 'active',
    courseCount: Number(row.course_count ?? 0),
  };
}

function toInvitation(row: Record<string, unknown>): InstructorInvitationEntry {
  return {
    id: String(row.id),
    email: String(row.email),
    firstName: String(row.first_name),
    lastName: String(row.last_name),
    title: typeof row.title === 'string' ? row.title : null,
    status: (['accepted', 'revoked', 'expired'] as const).includes(row.status as never)
      ? (row.status as InstructorInvitationEntry['status'])
      : 'pending',
    expiresAt: String(row.expires_at ?? ''),
    createdAt: String(row.created_at ?? ''),
  };
}

export class InstructorAdminRepository {
  constructor(private readonly clientOverride?: SupabaseClient<Database>) {}

  private resolveClient(): Result<SupabaseClient<Database>> {
    if (this.clientOverride) return ok(this.clientOverride);
    const result = getSupabaseClient();
    return result.ok ? ok(result.data) : err(result.error);
  }

  async listInstructors(): Promise<Result<readonly InstructorDirectoryEntry[]>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await (client.data as LooseClient).rpc('admin_list_instructors');
    if (error) return err(mapSupabaseError(error));
    return ok(Array.isArray(data) ? data.map((row) => toEntry(row as Record<string, unknown>)) : []);
  }

  async listInvitations(): Promise<Result<readonly InstructorInvitationEntry[]>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await (client.data as LooseClient)
      .from('instructor_invitations')
      .select('id,email,first_name,last_name,title,status,expires_at,created_at')
      .order('created_at', { ascending: false });
    if (error) return err(mapSupabaseError(error));
    return ok(Array.isArray(data) ? data.map((row) => toInvitation(row as Record<string, unknown>)) : []);
  }

  async promoteExistingUser(email: string): Promise<Result<string>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await (client.data as LooseClient).rpc('admin_promote_instructor', {
      p_email: email.trim(),
    });
    if (error) return err(mapSupabaseError(error));
    return ok(String(data ?? 'unknown'));
  }

  async revokeInstructor(profileId: string): Promise<Result<string>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await (client.data as LooseClient).rpc('admin_revoke_instructor', {
      p_profile_id: profileId,
    });
    if (error) return err(mapSupabaseError(error));
    return ok(String(data ?? 'unknown'));
  }

  async setAccountStatus(profileId: string, status: 'active' | 'suspended' | 'disabled'): Promise<Result<boolean>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await (client.data as LooseClient).rpc('admin_set_account_status', {
      p_profile_id: profileId,
      p_status: status,
    });
    if (error) return err(mapSupabaseError(error));
    return ok(Boolean(data));
  }

  async createInvitation(input: CreateInstructorInvitationInput): Promise<Result<InstructorInvitationEntry>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    if (!input.email.trim()) return err(denied());
    const { data, error } = await (client.data as LooseClient)
      .from('instructor_invitations')
      .insert({
        email: input.email.trim().toLowerCase(),
        first_name: input.firstName.trim(),
        last_name: input.lastName.trim(),
        title: input.title?.trim() || null,
        expertise: input.expertise?.trim() || null,
        bio: input.bio?.trim() || null,
      })
      .select('id,email,first_name,last_name,title,status,expires_at,created_at')
      .maybeSingle();
    if (error) return err(mapSupabaseError(error));
    if (!data) return err(denied());
    return ok(toInvitation(data as Record<string, unknown>));
  }


  async updateInstructorProfile(
    profileId: string,
    input: { readonly title?: string | null; readonly expertise?: string | null; readonly bio?: string | null },
  ): Promise<Result<boolean>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await (client.data as LooseClient).rpc('admin_update_instructor_profile', {
      p_profile_id: profileId,
      p_title: input.title ?? null,
      p_expertise: input.expertise ?? null,
      p_bio: input.bio ?? null,
    });
    if (error) return err(mapSupabaseError(error));
    return ok(Boolean(data));
  }

  async assignCourseInstructor(courseId: string, profileId: string): Promise<Result<boolean>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await (client.data as LooseClient).rpc('admin_assign_course_instructor', {
      p_course_id: courseId,
      p_profile_id: profileId,
    });
    if (error) return err(mapSupabaseError(error));
    return ok(Boolean(data));
  }

  async removeCourseInstructor(courseId: string, profileId: string): Promise<Result<boolean>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await (client.data as LooseClient).rpc('admin_remove_course_instructor', {
      p_course_id: courseId,
      p_profile_id: profileId,
    });
    if (error) return err(mapSupabaseError(error));
    return ok(Boolean(data));
  }

  async resendInvitation(invitationId: string): Promise<Result<void>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { error } = await (client.data as LooseClient).functions.invoke('admin-invite-instructor', {
      body: { invitationId },
    });
    if (error) return err(mapSupabaseError(error));
    return ok(undefined);
  }

  async cancelInvitation(id: string): Promise<Result<void>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { error } = await (client.data as LooseClient)
      .from('instructor_invitations')
      .update({ status: 'revoked', updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) return err(mapSupabaseError(error));
    return ok(undefined);
  }
}
