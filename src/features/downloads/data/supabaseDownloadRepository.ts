import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { CourseId, DownloadEntitlement } from '@/contracts/models';
import type { Database } from '@/data/supabase/database.types';
import {
  accountAbortedResult,
  AccountScopeManager,
  defaultAccountScopeManager,
} from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { logSafeError, mapSupabaseError } from '@/services/supabase/errorMapper';

export interface SupabaseDownloadRepositoryOptions {
  readonly client?: SupabaseClient<Database>;
  readonly accountScope?: AccountScopeManager;
  readonly downloadsEnabled?: boolean;
}

const DEFAULT_SIGNED_TTL_SECONDS = 300;

/**
 * Entitled lesson-media download repository.
 * Verifies active enrollment before issuing short-lived signed URLs from `lesson-media`.
 */
export class SupabaseDownloadRepository {
  private readonly injectedClient?: SupabaseClient<Database>;
  private readonly accountScope: AccountScopeManager;
  private readonly downloadsEnabled: boolean;

  constructor(options: SupabaseDownloadRepositoryOptions = {}) {
    this.injectedClient = options.client;
    this.accountScope = options.accountScope ?? defaultAccountScopeManager;
    this.downloadsEnabled = options.downloadsEnabled ?? true;
  }

  private resolveClient(): Result<SupabaseClient<Database>> {
    return this.injectedClient ? ok(this.injectedClient) : getSupabaseClient();
  }

  async listDownloadEntitlements(
    courseId: CourseId,
  ): Promise<Result<readonly DownloadEntitlement[]>> {
    if (!this.downloadsEnabled) {
      return err(
        new AppError({
          code: 'FORBIDDEN',
          messageKey: 'downloads.disabled',
          safeMessage: 'Çevrimdışı indirme özelliği şu anda kapalı.',
          causeCode: 'DOWNLOADS_FEATURE_GATED',
        }),
      );
    }

    if (!courseId.trim()) {
      return err(
        new AppError({
          code: 'VALIDATION',
          messageKey: 'downloads.courseIdRequired',
          safeMessage: 'Kurs kimliği gereklidir.',
          causeCode: 'DOWNLOADS_COURSE_ID_EMPTY',
        }),
      );
    }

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
            safeMessage: 'İndirmeler için oturum açmanız gerekiyor.',
            causeCode: '28000',
          }),
        );
      }

      const { data: enrollment, error: enrollErr } = await client
        .from('enrollments')
        .select('id')
        .eq('profile_id', userId)
        .eq('course_id', courseId)
        .maybeSingle();

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (enrollErr) {
        const mapped = mapSupabaseError(enrollErr);
        logSafeError(mapped);
        return err(mapped);
      }

      if (!enrollment) {
        return err(
          new AppError({
            code: 'FORBIDDEN',
            messageKey: 'downloads.notEnrolled',
            safeMessage: 'İçerik indirmek için bu kursa kayıtlı olmanız gerekir.',
            causeCode: 'not_enrolled',
          }),
        );
      }

      const { data: records, error: recErr } = await client
        .from('content_downloads')
        .select('*')
        .eq('profile_id', userId)
        .eq('course_id', courseId)
        .neq('status', 'revoked');

      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      if (recErr) {
        const mapped = mapSupabaseError(recErr);
        logSafeError(mapped);
        return err(mapped);
      }

      const entitlements: DownloadEntitlement[] = [];
      const expiresAt = new Date(Date.now() + DEFAULT_SIGNED_TTL_SECONDS * 1000).toISOString();

      for (const row of records ?? []) {
        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        const storagePath = `${courseId}/${row.lesson_id}/${row.asset_id}`;
        const { data: signed } = await client.storage
          .from('lesson-media')
          .createSignedUrl(storagePath, DEFAULT_SIGNED_TTL_SECONDS);

        if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
        if (signed?.signedUrl) {
          entitlements.push({
            assetId: row.asset_id,
            lessonId: row.lesson_id,
            version: row.content_version,
            checksum: row.checksum ?? null,
            bytes: row.bytes ?? null,
            signedUrl: signed.signedUrl,
            expiresAt,
          });
        }
      }

      return ok(entitlements);
    } catch (caught) {
      if (this.accountScope.isStale(epoch, signal)) return accountAbortedResult();
      const mapped = mapSupabaseError(caught);
      logSafeError(mapped);
      return err(mapped);
    }
  }
}
