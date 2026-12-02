import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  IsoUtcTimestamp,
  OperationId,
  SaveStudyPlanInput,
  StudyPlanEvent,
} from '@/contracts/models';
import type { Database, Tables } from '@/data/supabase/database.types';
import { validateStudyPlanInput } from '@/features/calendar/domain/calendarValidation';
import {
  accountAbortedResult,
  AccountScopeManager,
  defaultAccountScopeManager,
} from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';

export interface SupabaseCalendarRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
}

function mapStudyPlanRow(row: Tables<'learning_events'>): StudyPlanEvent {
  return {
    id: row.id,
    profileId: row.profile_id,
    title: row.title,
    notes: row.notes ?? null,
    courseId: row.course_id ?? null,
    lessonId: row.lesson_id ?? null,
    startsAtUtc: row.starts_at,
    durationMinutes: row.duration_minutes,
    timezone: row.tz,
    status: row.status,
    revision: row.revision,
    deletedAt: row.deleted_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Calendar study-plan repository with UTC + IANA timezone validation,
 * optimistic revision conflict checks, and tombstone deletions.
 */
export class SupabaseCalendarRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;

  constructor(options: SupabaseCalendarRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    return this.injectedClient ? ok(this.injectedClient) : getSupabaseClient();
  }

  private async requireUserId(client: SupabaseClient<Database>): Promise<Result<string>> {
    const { data } = await client.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Takvim planları için oturum açmanız gerekiyor.',
          causeCode: '28000',
        }),
      );
    }
    return ok(userId);
  }

  async listStudyPlans(input: {
    readonly fromUtc: IsoUtcTimestamp;
    readonly toUtc: IsoUtcTimestamp;
  }): Promise<Result<readonly StudyPlanEvent[]>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    try {
      const { data, error } = await client
        .from('learning_events')
        .select('*')
        .eq('profile_id', uidRes.data)
        .is('deleted_at', null)
        .gte('starts_at', input.fromUtc)
        .lte('starts_at', input.toUtc)
        .order('starts_at', { ascending: true });

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }

      return ok((data ?? []).map(mapStudyPlanRow));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async saveStudyPlan(input: SaveStudyPlanInput): Promise<Result<StudyPlanEvent>> {
    const validRes = validateStudyPlanInput(input);
    if (!validRes.ok) return validRes;
    const clean = validRes.data;

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    try {
      if (clean.id) {
        const { data: existing, error: fetchErr } = await client
          .from('learning_events')
          .select('id, profile_id, revision')
          .eq('id', clean.id)
          .eq('profile_id', uidRes.data)
          .maybeSingle();

        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        if (fetchErr) {
          const mapped = mapSupabaseError(fetchErr);
          logSafeError(mapped);
          return err(mapped);
        }

        if (!existing) {
          return err(
            new AppError({
              code: 'NOT_FOUND',
              messageKey: 'calendar.planNotFound',
              safeMessage: 'Çalışma planı bulunamadı.',
              causeCode: 'P0002',
            }),
          );
        }

        if (existing.revision !== clean.expectedRevision) {
          return err(
            new AppError({
              code: 'CONFLICT',
              messageKey: 'calendar.revisionConflict',
              safeMessage: 'Plan başka bir cihazda güncellenmiş. Lütfen yenileyin.',
              causeCode: 'revision_conflict',
            }),
          );
        }

        const { data: updated, error: updateErr } = await client
          .from('learning_events')
          .update({
            title: clean.title,
            notes: clean.notes ?? null,
            course_id: clean.courseId ?? null,
            lesson_id: clean.lessonId ?? null,
            starts_at: clean.startsAtUtc,
            duration_minutes: clean.durationMinutes,
            tz: clean.timezone,
            status: clean.status,
            revision: existing.revision + 1,
            operation_id: clean.operationId,
          })
          .eq('id', clean.id)
          .eq('profile_id', uidRes.data)
          .select('*')
          .maybeSingle();

        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        if (updateErr || !updated) {
          const mapped = mapSupabaseError(updateErr ?? { code: 'UNKNOWN' });
          logSafeError(mapped);
          return err(mapped);
        }
        return ok(mapStudyPlanRow(updated));
      }

      const { data: inserted, error: insertErr } = await client
        .from('learning_events')
        .insert({
          profile_id: uidRes.data,
          title: clean.title,
          notes: clean.notes ?? null,
          course_id: clean.courseId ?? null,
          lesson_id: clean.lessonId ?? null,
          starts_at: clean.startsAtUtc,
          duration_minutes: clean.durationMinutes,
          tz: clean.timezone,
          status: clean.status,
          revision: 1,
          operation_id: clean.operationId,
        })
        .select('*')
        .maybeSingle();

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (insertErr || !inserted) {
        const mapped = mapSupabaseError(insertErr ?? { code: 'UNKNOWN' });
        logSafeError(mapped);
        return err(mapped);
      }
      return ok(mapStudyPlanRow(inserted));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async deleteStudyPlan(input: {
    readonly id: string;
    readonly expectedRevision: number;
    readonly operationId: OperationId;
  }): Promise<Result<void>> {
    if (!input.id.trim() || !input.operationId.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'calendar.invalidDeleteInput',
          safeMessage: 'Geçersiz silme isteği.',
          causeCode: 'CALENDAR_DELETE_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const uidRes = await this.requireUserId(client);
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (!uidRes.ok) return uidRes;

    try {
      const { data: existing, error: fetchErr } = await client
        .from('learning_events')
        .select('id, revision')
        .eq('id', input.id)
        .eq('profile_id', uidRes.data)
        .maybeSingle();

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (fetchErr) {
        const mapped = mapSupabaseError(fetchErr);
        logSafeError(mapped);
        return err(mapped);
      }
      if (!existing) {
        return err(
          new AppError({
            code: 'NOT_FOUND',
            messageKey: 'calendar.planNotFound',
            safeMessage: 'Çalışma planı bulunamadı.',
            causeCode: 'P0002',
          }),
        );
      }
      if (existing.revision !== input.expectedRevision) {
        return err(
          new AppError({
            code: 'CONFLICT',
            messageKey: 'calendar.revisionConflict',
            safeMessage: 'Plan başka bir cihazda güncellenmiş.',
            causeCode: 'revision_conflict',
          }),
        );
      }

      const { error: delErr } = await client
        .from('learning_events')
        .update({
          deleted_at: new Date().toISOString(),
          revision: existing.revision + 1,
          operation_id: input.operationId,
        })
        .eq('id', input.id)
        .eq('profile_id', uidRes.data);

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (delErr) {
        const mapped = mapSupabaseError(delErr);
        logSafeError(mapped);
        return err(mapped);
      }
      return ok(undefined);
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }
}
