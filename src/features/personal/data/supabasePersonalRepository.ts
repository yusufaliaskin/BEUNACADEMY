import type { Result } from '@/contracts/errors';
import { AppError, err } from '@/contracts/errors';
import type {
  AppNotification,
  BookmarkItem,
  CourseId,
  DeviceTokenRegistration,
  DownloadEntitlement,
  IsoUtcTimestamp,
  LearnerProgressSummary,
  OperationId,
  PaginatedResult,
  SaveStudyPlanInput,
  SetBookmarkInput,
  StreakSummary,
  StudyPlanEvent,
  UpdatePreferencesInput,
  UpdateProfileInput,
  UserPreferences,
  UserProfile,
  XpTransaction,
} from '@/contracts/models';
import type { PersonalRepository } from '@/contracts/repositories';
import { SupabaseBookmarkRepository } from '@/features/bookmarks/data/supabaseBookmarkRepository';
import { SupabaseCalendarRepository } from '@/features/calendar/data/supabaseCalendarRepository';
import { SupabaseDownloadRepository } from '@/features/downloads/data/supabaseDownloadRepository';
import { SupabaseNotificationRepository } from '@/features/notifications/data/supabaseNotificationRepository';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { AccountScopeManager, defaultAccountScopeManager } from '@/services/auth/accountScope';

export interface SupabasePersonalRepositoryDeps {
  readonly accountScope?: AccountScopeManager;
  readonly profileRepo?: SupabaseProfileRepository;
  readonly bookmarkRepo?: SupabaseBookmarkRepository;
  readonly calendarRepo?: SupabaseCalendarRepository;
  readonly notificationRepo?: SupabaseNotificationRepository;
  readonly downloadRepo?: SupabaseDownloadRepository;
  readonly gamificationPort?: Pick<
    PersonalRepository,
    'getProgressSummary' | 'getXpLedger' | 'getStreakSummary'
  >;
}

/**
 * Facade implementing the full PersonalRepository contract by delegating to
 * domain-specific B3 repositories (and optional B2 gamification read port).
 */
export class SupabasePersonalRepository implements PersonalRepository {
  private readonly profileRepo: SupabaseProfileRepository;
  private readonly bookmarkRepo: SupabaseBookmarkRepository;
  private readonly calendarRepo: SupabaseCalendarRepository;
  private readonly notificationRepo: SupabaseNotificationRepository;
  private readonly downloadRepo: SupabaseDownloadRepository;
  private readonly gamificationPort?: Pick<
    PersonalRepository,
    'getProgressSummary' | 'getXpLedger' | 'getStreakSummary'
  >;

  constructor(deps: SupabasePersonalRepositoryDeps = {}) {
    const scope = deps.accountScope ?? defaultAccountScopeManager;
    this.profileRepo = deps.profileRepo ?? new SupabaseProfileRepository({ accountScope: scope });
    this.bookmarkRepo = deps.bookmarkRepo ?? new SupabaseBookmarkRepository({ accountScope: scope });
    this.calendarRepo = deps.calendarRepo ?? new SupabaseCalendarRepository({ accountScope: scope });
    this.notificationRepo =
      deps.notificationRepo ?? new SupabaseNotificationRepository({ accountScope: scope });
    this.downloadRepo = deps.downloadRepo ?? new SupabaseDownloadRepository({ accountScope: scope });
    this.gamificationPort = deps.gamificationPort;
  }

  getProfile(): Promise<Result<UserProfile>> {
    return this.profileRepo.getProfile();
  }

  updateProfile(input: UpdateProfileInput): Promise<Result<UserProfile>> {
    return this.profileRepo.updateProfile(input);
  }

  getPreferences(): Promise<Result<UserPreferences>> {
    return this.profileRepo.getPreferences();
  }

  updatePreferences(input: UpdatePreferencesInput): Promise<Result<UserPreferences>> {
    return this.profileRepo.updatePreferences(input);
  }

  async getProgressSummary(): Promise<Result<LearnerProgressSummary>> {
    if (this.gamificationPort) {
      return this.gamificationPort.getProgressSummary();
    }
    return err(
      new AppError({
        code: 'NOT_FOUND',
        messageKey: 'gamification.notWired',
        safeMessage: 'İlerleme özeti servisi bağlı değil.',
        causeCode: 'GAMIFICATION_PORT_MISSING',
      }),
    );
  }

  async getXpLedger(input?: {
    readonly cursor?: string | null;
    readonly limit?: number;
  }): Promise<Result<PaginatedResult<XpTransaction>>> {
    if (this.gamificationPort) {
      return this.gamificationPort.getXpLedger(input);
    }
    return err(
      new AppError({
        code: 'NOT_FOUND',
        messageKey: 'gamification.notWired',
        safeMessage: 'XP geçmişi servisi bağlı değil.',
        causeCode: 'GAMIFICATION_PORT_MISSING',
      }),
    );
  }

  async getStreakSummary(): Promise<Result<StreakSummary>> {
    if (this.gamificationPort) {
      return this.gamificationPort.getStreakSummary();
    }
    return err(
      new AppError({
        code: 'NOT_FOUND',
        messageKey: 'gamification.notWired',
        safeMessage: 'Seri özeti servisi bağlı değil.',
        causeCode: 'GAMIFICATION_PORT_MISSING',
      }),
    );
  }

  listBookmarks(): Promise<Result<readonly BookmarkItem[]>> {
    return this.bookmarkRepo.listBookmarks();
  }

  setBookmark(input: SetBookmarkInput): Promise<Result<BookmarkItem>> {
    return this.bookmarkRepo.setBookmark(input);
  }

  listStudyPlans(input: {
    readonly fromUtc: IsoUtcTimestamp;
    readonly toUtc: IsoUtcTimestamp;
  }): Promise<Result<readonly StudyPlanEvent[]>> {
    return this.calendarRepo.listStudyPlans(input);
  }

  saveStudyPlan(input: SaveStudyPlanInput): Promise<Result<StudyPlanEvent>> {
    return this.calendarRepo.saveStudyPlan(input);
  }

  deleteStudyPlan(input: {
    readonly id: string;
    readonly expectedRevision: number;
    readonly operationId: OperationId;
  }): Promise<Result<void>> {
    return this.calendarRepo.deleteStudyPlan(input);
  }

  listNotifications(input?: {
    readonly cursor?: string | null;
    readonly limit?: number;
  }): Promise<Result<PaginatedResult<AppNotification>>> {
    return this.notificationRepo.listNotifications(input);
  }

  markNotificationRead(notificationId: string): Promise<Result<void>> {
    return this.notificationRepo.markNotificationRead(notificationId);
  }

  markAllNotificationsRead(): Promise<Result<void>> {
    return this.notificationRepo.markAllNotificationsRead();
  }

  registerDeviceToken(registration: DeviceTokenRegistration): Promise<Result<void>> {
    return this.notificationRepo.registerDeviceToken(registration);
  }

  unregisterDeviceToken(token: string): Promise<Result<void>> {
    return this.notificationRepo.unregisterDeviceToken(token);
  }

  listDownloadEntitlements(courseId: CourseId): Promise<Result<readonly DownloadEntitlement[]>> {
    return this.downloadRepo.listDownloadEntitlements(courseId);
  }
}
