import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { BookmarkItem, SetBookmarkInput } from '@/contracts/models';
import type { Database } from '@/data/supabase/database.types';
import {
  accountAbortedResult,
  AccountScopeManager,
  defaultAccountScopeManager,
} from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';
import { invalidateLessonCourseContext } from '@/features/courses/data/supabaseCatalogRepository';

export interface SupabaseBookmarkRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
}

interface LooseQuery extends PromiseLike<{ data: unknown; error: unknown }> {
  select(columns?: string): LooseQuery;
  eq(column: string, value: unknown): LooseQuery;
  order(column: string, options?: { ascending?: boolean }): LooseQuery;
  maybeSingle(): PromiseLike<{ data: unknown; error: unknown }>;
  upsert(row: Record<string, unknown>, options?: { onConflict?: string }): PromiseLike<{ data: unknown; error: unknown }>;
  delete(): LooseQuery;
}

function loose(client: SupabaseClient<Database>) {
  return (client as unknown as { from(table: string): LooseQuery }).from.bind(client);
}

type BookmarkRow = { course_id: string; profile_id: string; created_at: string };

function mapBookmarkRow(row: BookmarkRow): BookmarkItem {
  return {
    id: row.course_id,
    profileId: row.profile_id,
    itemType: 'course',
    itemId: row.course_id,
    bookmarked: true,
    revision: 0,
    updatedAt: row.created_at,
  };
}

/**
 * Supabase-backed desired-state bookmark repository using `set_bookmark_v2`.
 * Never performs blind toggle on retry; coalesces concurrent retries per operationId.
 */
export class SupabaseBookmarkRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;
  private readonly inFlightOps = new Map<string, Promise<Result<BookmarkItem>>>();
  private readonly completedOps = new Map<string, BookmarkItem>();

  constructor(options: SupabaseBookmarkRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    return this.injectedClient ? ok(this.injectedClient) : getSupabaseClient();
  }

  async listBookmarks(): Promise<Result<readonly BookmarkItem[]>> {
    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const { epoch, signal } = this.accountScope.captureRequestContext();

    try {
      const { data: sessionData } = await client.auth.getSession();
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const userId = sessionData.session?.user.id;
      if (!userId) {
        return err(
          new AppError({
            code: 'AUTH_REQUIRED',
            messageKey: 'error.authRequired',
            safeMessage: 'Yer imlerini görmek için oturum açmanız gerekiyor.',
            causeCode: '28000',
          }),
        );
      }

      const { data, error } = await loose(client)('course_bookmarks')
        .select('course_id, profile_id, created_at')
        .eq('profile_id', userId)
        .order('created_at', { ascending: false });

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }

      return ok((Array.isArray(data) ? data as BookmarkRow[] : []).map(mapBookmarkRow));
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }

  async setBookmark(input: SetBookmarkInput): Promise<Result<BookmarkItem>> {
    if (!input.itemId.trim() || !input.operationId.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'bookmarks.invalidInput',
          safeMessage: 'Geçersiz yer imi isteği.',
          causeCode: 'BOOKMARK_VALIDATION',
        }),
      );
    }

    const clientRes = this.resolveClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data;

    const accountId = this.accountScope.getAccountId() ?? 'anonymous';
    const dedupKey = `${accountId}::${input.operationId}`;

    const completed = this.completedOps.get(dedupKey);
    if (completed) {
      return ok(completed);
    }

    const inFlight = this.inFlightOps.get(dedupKey);
    if (inFlight) {
      return inFlight;
    }

    const { epoch, signal } = this.accountScope.captureRequestContext();

    const promise = (async (): Promise<Result<BookmarkItem>> => {
      try {
        const { data: sessionData } = await client.auth.getSession();
        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        if (!sessionData.session) {
          return err(
            new AppError({
              code: 'AUTH_REQUIRED',
              messageKey: 'error.authRequired',
              safeMessage: 'Yer imi güncellemek için oturum açmanız gerekiyor.',
              causeCode: '28000',
            }),
          );
        }

        const table = loose(client)('course_bookmarks');
        const { error } = input.desiredState
          ? await table.upsert(
              { profile_id: sessionData.session.user.id, course_id: input.itemId },
              { onConflict: 'profile_id,course_id' },
            )
          : await table.delete().eq('profile_id', sessionData.session.user.id).eq('course_id', input.itemId);

        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        if (error) {
          const mapped = mapSupabaseError(error);
          logSafeError(mapped);
          return err(mapped);
        }

        const item: BookmarkItem = {
          id: input.itemId,
          profileId: sessionData.session.user.id,
          itemType: 'course',
          itemId: input.itemId,
          bookmarked: input.desiredState,
          revision: input.expectedRevision,
          updatedAt: new Date().toISOString(),
        };
        this.completedOps.set(dedupKey, item);
        if (input.itemType === 'course') invalidateLessonCourseContext(input.itemId);
        return ok(item);
      } catch (caught) {
        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        const mapped = mapSupabaseError(caught);
        logSafeError(mapped);
        return err(mapped);
      } finally {
        this.inFlightOps.delete(dedupKey);
      }
    })();

    this.inFlightOps.set(dedupKey, promise);
    return promise;
  }
}
