import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { BookmarkItem, SetBookmarkInput } from '@/contracts/models';
import type { Database, Tables } from '@/data/supabase/database.types';
import {
  accountAbortedResult,
  AccountScopeManager,
  defaultAccountScopeManager,
} from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';

export interface SupabaseBookmarkRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
}

function mapBookmarkRow(row: Tables<'saved_items'>): BookmarkItem {
  return {
    id: row.id,
    profileId: row.profile_id,
    itemType: row.item_type,
    itemId: row.item_id,
    bookmarked: row.bookmarked && row.deleted_at === null,
    revision: row.revision,
    updatedAt: row.updated_at,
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

      const { data, error } = await client
        .from('saved_items')
        .select('*')
        .eq('profile_id', userId)
        .eq('bookmarked', true)
        .is('deleted_at', null)
        .order('updated_at', { ascending: false });

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (error) {
        const mapped = mapSupabaseError(error);
        logSafeError(mapped);
        return err(mapped);
      }

      return ok((data ?? []).map(mapBookmarkRow));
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

        const { data, error } = await client.rpc('set_bookmark_v2', {
          p_item_type: input.itemType,
          p_item_id: input.itemId,
          p_desired_state: input.desiredState,
          p_expected_revision: input.expectedRevision,
          p_operation_id: input.operationId,
        });

        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        if (error || !data) {
          const mapped = mapSupabaseError(error ?? { code: 'UNKNOWN' });
          logSafeError(mapped);
          return err(mapped);
        }

        const item = mapBookmarkRow(data);
        this.completedOps.set(dedupKey, item);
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
