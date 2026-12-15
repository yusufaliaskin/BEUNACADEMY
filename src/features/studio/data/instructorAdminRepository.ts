import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { Database } from '@/data/supabase/database.types';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';
import { isValidEmail, normalizeRole, validatePersonName } from '@/features/auth/domain/accountValidation';
import type { AccountStatus, UserRole } from '@/contracts/models';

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
  readonly accountStatus: AccountStatus;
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
  // Delivery-claim fields, mapped when present. NOTE (V19-59, honest scope): the live hosted
  // instructor_invitations has none of these columns yet — they arrive with 0037, step 1 of the HELD
  // rollout batch. Until the batch through 0061/0062 is applied + re-probed, they are always null on
  // this path, so a delivery lock is PROCESS-LIFETIME ONLY and does NOT survive remount/restart.
  // Durability is hosted-blocked, not delivered here; the resend pre-read fails closed meanwhile.
  readonly deliveryId: string | null;
  readonly deliveryRequestedAt: string | null;
  readonly authUserId: string | null;
}

/**
 * Result of the 0061 admin_reconcile_instructor_invitation_delivery RPC. Distinct outcomes so the UI
 * can never collapse a still-uncertain delivery into a success or an auto-retryable failure, and
 * never treat a terminal (no-longer-pending) invitation as "definitely failed → fresh send is safe".
 */
export type InstructorDeliveryOutcome =
  | { readonly kind: 'success'; readonly authUserId: string | null }
  | { readonly kind: 'definitiveFailure'; readonly previousDeliveryId: string | null }
  | { readonly kind: 'deferred'; readonly deliveryId: string | null }
  | { readonly kind: 'uncertain'; readonly authUserId: string | null }
  | { readonly kind: 'noLongerPending' };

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

const INVITATION_BASE_COLUMNS = 'id,email,first_name,last_name,title,status,expires_at,created_at';
const INVITATION_DELIVERY_COLUMNS = 'delivery_id,delivery_requested_at,auth_user_id';

function toInvitation(row: Record<string, unknown>): InstructorInvitationEntry {
  const expiresAt = typeof row.expires_at === 'string' ? row.expires_at : '';
  const status = row.status === 'accepted' || row.status === 'revoked' || row.status === 'expired'
    ? row.status : Date.parse(expiresAt) <= Date.now() ? 'expired' : 'pending';
  return {
    id: String(row.id),
    email: String(row.email),
    firstName: String(row.first_name),
    lastName: String(row.last_name),
    title: typeof row.title === 'string' ? row.title : null,
    status,
    expiresAt,
    createdAt: String(row.created_at ?? ''),
    deliveryId: typeof row.delivery_id === 'string' ? row.delivery_id : null,
    deliveryRequestedAt: typeof row.delivery_requested_at === 'string' ? row.delivery_requested_at : null,
    authUserId: typeof row.auth_user_id === 'string' ? row.auth_user_id : null,
  };
}

// PostgREST/Postgres signatures that the requested column is not present in the live schema (the
// held batch has not added delivery_id yet). Distinguishes a fail-closed schema gap from transport.
function isSchemaMismatch(raw: unknown): boolean {
  const obj = (raw ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : '';
  const message = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
  if (code === '42703' || code === 'PGRST204' || code === 'PGRST100') return true;
  return /column .* does not exist|does not exist|schema cache|could not find the .* column/.test(message);
}

async function readFunctionErrorToken(error: unknown): Promise<string | null> {
  const context = (error as { context?: unknown } | null)?.context;
  if (typeof context !== 'object' || context === null) return null;
  const json = (context as { json?: unknown }).json;
  if (typeof json !== 'function') return null;
  try {
    const body = await (json as () => Promise<unknown>)();
    const token = (body as { error?: unknown } | null)?.error;
    return typeof token === 'string' ? token : null;
  } catch {
    return null;
  }
}

export class InstructorAdminRepository {  constructor(private readonly clientOverride?: SupabaseClient<Database>) {}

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
    const table = (client.data as LooseClient).from('instructor_invitations');
    let { data, error } = await table
      .select(`${INVITATION_BASE_COLUMNS},${INVITATION_DELIVERY_COLUMNS}`)
      .order('created_at', { ascending: false });
    // Hosted databases without 0037 lack the delivery columns (V19-59): degrade ONLY on
    // undefined_column; the delivery fields are then null and resend stays fail-closed.
    if ((error as { code?: string } | null)?.code === '42703') {
      ({ data, error } = await table.select(INVITATION_BASE_COLUMNS).order('created_at', { ascending: false }));
    }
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
    const names = validatePersonName(input);
    const email = input.email.trim().toLowerCase();
    if (!names.ok || !isValidEmail(email)) {
      return err(new AppError({ code: 'VALIDATION', messageKey: 'studio.invalidInvitation',
        safeMessage: 'Geçerli bir ad, soyad ve e-posta adresi girin.' }));
    }
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await (client.data as LooseClient).rpc('admin_create_instructor_invitation', {
      p_email: email,
      p_first_name: names.firstName,
      p_last_name: names.lastName,
      p_title: input.title?.trim() || null,
      p_expertise: input.expertise?.trim() || null,
      p_bio: input.bio?.trim() || null,
    });
    if (error) return err(mapSupabaseError(error));
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== 'object' || typeof (row as Record<string, unknown>).id !== 'string') return err(denied());
    return ok(toInvitation(row as Record<string, unknown>));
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

  /**
   * Reads the authoritative delivery state from the 0061 RPC — the ONLY reconcile path. Preserves
   * the RPC's four-way semantics: a provable success, a definitive failure that unlocks a fresh
   * send, a deferred (too-soon) failure carrying the live claim, and an uncertain outcome that must
   * keep the resend locked. A 42501 non-admin rejection and transport errors surface typed.
   */
  async reconcileInvitationDelivery(invitationId: string): Promise<Result<InstructorDeliveryOutcome>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await (client.data as LooseClient)
      .rpc('admin_reconcile_instructor_invitation_delivery', { p_invitation_id: invitationId });
    if (error) return err(mapSupabaseError(error));
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
    const fields = row ?? {};
    const outcome = typeof fields.outcome === 'string' ? fields.outcome : null;
    const authUserId = typeof fields.authUserId === 'string' ? fields.authUserId : null;
    const deliveryId = typeof fields.deliveryId === 'string' ? fields.deliveryId : null;
    const previousDeliveryId = typeof fields.previousDeliveryId === 'string' ? fields.previousDeliveryId : null;
    switch (outcome) {
      case 'delivered':
        return ok({ kind: 'success', authUserId });
      case 'not_delivered':
        return ok({ kind: 'definitiveFailure', previousDeliveryId });
      case 'reconcile_too_soon':
        return ok({ kind: 'deferred', deliveryId });
      case 'existing_account':
        // An account already exists for the invitee, so the send's effect is unproven: keep locked.
        return ok({ kind: 'uncertain', authUserId });
      case 'not_pending':
        // 0061 returns this for a TERMINAL invitation (accepted/revoked/expired). It is NOT a
        // delivery failure, so it must not unlock a fresh send; surface "no longer pending" (V19-63).
        return ok({ kind: 'noLongerPending' });
      case 'nothing_to_reconcile':
        return ok({ kind: 'definitiveFailure', previousDeliveryId: null });
      case 'not_found':
        return err(new AppError({ code: 'NOT_FOUND', messageKey: 'studio.invitationNotFound',
          safeMessage: 'Bekleyen davet bulunamadı.' }));
      default:
        // Never invent a success for an unrecognised token; keep the resend locked.
        return err(new AppError({ code: 'UNKNOWN', messageKey: 'studio.invitationDeliveryUnconfirmed',
          retryable: false, safeMessage: 'Davet teslimatı hâlâ doğrulanamadı; yeniden gönderim kilitli.' }));
    }
  }

  async resendInvitation(invitationId: string): Promise<Result<void>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    // Read the claim BEFORE the non-idempotent send. A pending row still holding a delivery_id has
    // an unproven external effect; resending would double-invite, so refuse and route the operator
    // through reconcileInvitationDelivery. There is deliberately no compatibility branch here: the
    // typed LooseClient declares `.eq`, so an incompatible client is a compile error, not a silent
    // fall-through into a blind send (V19-61).
    const { data: claimData, error: claimError } = await (client.data as LooseClient)
      .from('instructor_invitations')
      .select('id,status,delivery_id')
      .eq('id', invitationId);
    if (claimError) {
      // Hosted has no delivery_id until the held batch through 0037 is applied; PostgREST then
      // rejects the unknown column. That is a fail-closed schema gap, not an opaque transport
      // error, so name it (V19-59). Any other read error still propagates typed. Never send blind.
      if (isSchemaMismatch(claimError)) {
        return err(new AppError({ code: 'CONFLICT', messageKey: 'studio.invitationClaimSchemaUnavailable',
          retryable: false, safeMessage: 'Davet teslimat kilidi bu sürümde okunamıyor; veritabanı güncellemesi tamamlanana dek yeniden gönderim kapalıdır.' }));
      }
      return err(mapSupabaseError(claimError));
    }
    const claim = (Array.isArray(claimData) ? claimData[0] : claimData) as Record<string, unknown> | undefined;
    // No readable claim row (absent or RLS-hidden) is a server decision, not a client guess: refuse.
    if (!claim) {
      return err(new AppError({ code: 'CONFLICT', messageKey: 'studio.invitationDeliveryUnconfirmed',
        retryable: false, safeMessage: 'Davet teslimatı doğrulanamadı; yeniden gönderim kilitli.' }));
    }
    if (claim.status === 'pending' && typeof claim.delivery_id === 'string') {
      return err(new AppError({ code: 'CONFLICT', messageKey: 'studio.invitationDeliveryUnconfirmed',
        retryable: false, safeMessage: 'Davet teslimatı hâlâ doğrulanamadı; yeniden gönderim kilitli.' }));
    }
    const { error } = await (client.data as LooseClient).functions.invoke('admin-invite-instructor', {
      body: { invitationId },
    });
    if (error) {
      const token = await readFunctionErrorToken(error);
      if (token === 'invitation_already_delivered') {
        return err(new AppError({ code: 'CONFLICT', messageKey: 'studio.invitationAlreadyDelivered',
          retryable: false, safeMessage: 'Bu davet daha önce teslim edilmiş; eğitmen hesabı oluşturulmuş.' }));
      }
      if (token === 'invite_delivery_unconfirmed') {
        return err(new AppError({ code: 'CONFLICT', messageKey: 'studio.invitationDeliveryUnconfirmed',
          retryable: false, safeMessage: 'Davet teslimatı hâlâ doğrulanamadı; yeniden gönderim kilitli.' }));
      }
      if (token === 'invite_rate_limited') {
        return err(new AppError({ code: 'RATE_LIMIT', messageKey: 'studio.invitationRateLimited',
          retryable: true, safeMessage: 'Davet gönderimi için bekleme sınırı doldu, birazdan tekrar deneyin.' }));
      }
      return err(mapSupabaseError(error));
    }
    return ok(undefined);
  }

  async cancelInvitation(id: string): Promise<Result<void>> {
    const client = this.resolveClient();
    if (!client.ok) return client;
    const { data, error } = await (client.data as LooseClient).rpc('admin_cancel_instructor_invitation', {
      p_invitation_id: id,
    });
    if (error) return err(mapSupabaseError(error));
    if (data !== true) return err(new AppError({ code: 'NOT_FOUND', messageKey: 'studio.invitationNotFound',
      safeMessage: 'Bekleyen davet bulunamadı.' }));
    return ok(undefined);
  }
}
