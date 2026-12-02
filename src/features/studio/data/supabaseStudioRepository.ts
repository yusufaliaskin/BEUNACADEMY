import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { CourseId, CourseSummary, StudioCourseDraft, UserRole } from '@/contracts/models';
import type { StudioRepository } from '@/contracts/repositories';
import type { Database, Tables } from '@/data/supabase/database.types';
import {
  accountAbortedResult,
  AccountScopeManager,
  defaultAccountScopeManager,
} from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';

const STUDIO_ALLOWED_ROLES: ReadonlySet<UserRole> = new Set([
  'admin',
  'creator',
  'moderator',
]);

export interface SupabaseStudioRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
}

function mapCourseRow(row: Tables<'courses'>): CourseSummary {
  const skills = Array.isArray(row.skills_json)
    ? row.skills_json.filter((s): s is string => typeof s === 'string')
    : [];

  return {
    id: row.id,
    slug: row.slug,
    categoryId: row.category_id ?? null,
    category: null,
    title: row.title,
    subtitle: row.subtitle ?? null,
    description: row.description ?? null,
    coverKey: row.cover_key ?? null,
    coverUrl: null,
    difficulty: row.difficulty,
    language: row.language,
    estimatedMinutes: row.estimated_minutes ?? null,
    skills,
    published: row.published,
    contentVersion: row.content_version,
    moduleCount: null,
    lessonCount: null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Role-gated Studio repository (`admin | creator | moderator` only).
 * Server-authoritative role check via `profiles.role`; students are rejected with FORBIDDEN.
 */
export class SupabaseStudioRepository implements StudioRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;

  constructor(options: SupabaseStudioRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    return this.injectedClient ? ok(this.injectedClient) : getSupabaseClient();
  }

  private async requireStudioRole(
    client: SupabaseClient<Database>,
    epoch: number,
    signal: AbortSignal,
  ): Promise<Result<string>> {
    const { data: sessionData } = await client.auth.getSession();
    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    const userId = sessionData.session?.user.id;
    if (!userId) {
      return err(
        new AppError({
          code: 'AUTH_REQUIRED',
          messageKey: 'error.authRequired',
          safeMessage: 'Studio erişimi için oturum açmanız gerekiyor.',
          causeCode: '28000',
        }),
      );
    }

    const { data: profile, error } = await client
      .from('profiles')
      .select('id, role')
      .eq('id', userId)
      .maybeSingle();

    if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
    if (error) {
      const mapped = mapSupabaseError(error);
      logSafeError(mapped);
      return err(mapped);
    }

    if (!profile || !STUDIO_ALLOWED_ROLES.has(profile.role)) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'studio.roleRequired',
          safeMessage: 'Studio özellikleri yalnızca içerik üreticileri ve yöneticiler içindir.',
          causeCode: '42501',
        }),
      );
    }

    return ok(userId);
  }

  async listManagedCourses(): Promise<Result<readonly CourseSummary[]>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const roleRes = await this.requireStudioRole(client, epoch, signal);
    if (!roleRes.ok) return roleRes;

    try {
      const { data, error } = await client
        .from('courses')
        .select('*')
        .order('updated_at', { ascending: false });

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }

      return ok((data ?? []).map(mapCourseRow));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async saveCourseDraft(draft: StudioCourseDraft): Promise<Result<CourseSummary>> {
    if (!draft.title.trim() || !draft.slug.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'studio.invalidDraft',
          safeMessage: 'Kurs başlığı ve kısa adı zorunludur.',
          causeCode: 'STUDIO_DRAFT_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const roleRes = await this.requireStudioRole(client, epoch, signal);
    if (!roleRes.ok) return roleRes;

    try {
      const id = draft.id ?? draft.slug;
      const { data, error } = await client
        .from('courses')
        .upsert({
          id,
          slug: draft.slug,
          title: draft.title,
          subtitle: draft.subtitle,
          description: draft.description,
          category_id: draft.categoryId,
          difficulty: draft.difficulty,
          published: draft.published,
          content_version: draft.contentVersion,
        })
        .select('*')
        .maybeSingle();

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error || !data) {
        const mapped = mapSupabaseError(error ?? { code: 'UNKNOWN' });
        logSafeError(mapped);
        return err(mapped);
      }

      return ok(mapCourseRow(data));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async setCoursePublished(courseId: CourseId, published: boolean): Promise<Result<CourseSummary>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();
    const roleRes = await this.requireStudioRole(client, epoch, signal);
    if (!roleRes.ok) return roleRes;

    try {
      const { data, error } = await client
        .from('courses')
        .update({ published })
        .eq('id', courseId)
        .select('*')
        .maybeSingle();

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error || !data) {
        const mapped = mapSupabaseError(error ?? { code: 'P0002' });
        logSafeError(mapped);
        return err(mapped);
      }

      return ok(mapCourseRow(data));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }
}
