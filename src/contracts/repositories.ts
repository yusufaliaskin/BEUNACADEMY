/**
 * Locked repository & sync port interfaces for Beün Academy (v1.0.0).
 * Pure TypeScript — zero external package dependencies.
 */

import type { AppErrorCode, Result } from './errors';
import type {
  AppNotification,
  AuthCallbackSession,
  AuthProviderId,
  AuthSession,
  BeunInstalledPackage,
  BookmarkItem,
  CacheMetadata,
  CacheReadResult,
  CacheStrategy,
  CanonicalQuizSubmission,
  Category,
  ClearTemporaryCacheOutcome,
  ClientAttemptId,
  CompleteLessonOutcome,
  CourseDetail,
  CourseId,
  CourseListQuery,
  CourseSummary,
  DeleteAccountInput,
  DeviceTokenRegistration,
  DownloadEntitlement,
  DownloadPreferences,
  DownloadReconciliationReport,
  DownloadState,
  DownloadTaskRecord,
  Enrollment,
  FinalAssessmentDetailDto,
  FinalAttemptReceiptDto,
  FinalAttemptSummaryDto,
  IsoUtcTimestamp,
  LearnerProgressSummary,
  LessonDetail,
  LessonId,
  LessonProgress,
  OperationId,
  OutboxEnqueueInput,
  OutboxRecord,
  PaginatedResult,
  PasswordRecoveryStart,
  PasswordResetInput,
  QuizDetailDto,
  QuizAnswerPayload,
  QuizDraft,
  QuizId,
  SaveStudyPlanInput,
  SetBookmarkInput,
  SignInInput,
  SignUpInput,
  SignUpOutcome,
  StorageBreakdown,
  StreakSummary,
  StudioCourseDraft,
  StudyPlanEvent,
  SubmitQuizOutcome,
  SyncStatusSnapshot,
  UpdatePreferencesInput,
  UpdateProfileInput,
  UserId,
  UserPreferences,
  UserProfile,
  VerifiedQuizReceipt,
  VideoCheckpoint,
  XpTransaction,
} from './models';

export interface AuthRepository {
  getSession(): Promise<Result<AuthSession | null>>;
  /** Reads persisted auth state without changing account scope; used only during boot restoration. */
  getSessionSnapshot?(): Promise<Result<AuthSession | null>>;
  onAuthStateChange(listener: (session: AuthSession | null, event?: string) => void): () => void;
  signInWithPassword(input: SignInInput): Promise<Result<AuthSession>>;
  listSignInProviders?(signal?: AbortSignal): Promise<Result<readonly AuthProviderId[]>>;
  /**
   * Starts an external identity-provider sign-in. On the web the session arrives
   * through `exchangeAuthCode` after navigation, so `null` is returned. On native the
   * system browser closes back into the app and the exchanged session is returned.
   * Implementations that cannot run the flow must fail closed, never simulate success.
   */
  signInWithProvider?(provider: AuthProviderId): Promise<Result<AuthSession | null>>;
  signUp(input: SignUpInput): Promise<Result<SignUpOutcome>>;
  /** Supabase resends the signup confirmation email; unsupported providers omit it. */
  resendVerificationEmail?(
    email: string,
    options?: { readonly captchaToken?: string },
  ): Promise<Result<void>>;
  requestPasswordReset(input: PasswordResetInput): Promise<Result<void>>;
  /** Code-based recovery (local authority). Absent implementations use the link flow above. */
  beginPasswordRecovery?(
    email: string,
    options?: { readonly captchaToken?: string },
  ): Promise<Result<PasswordRecoveryStart>>;
  completePasswordRecovery?(input: {
    readonly email: string;
    readonly code: string;
    readonly newPassword: string;
  }): Promise<Result<void>>;
  updatePassword(newPassword: string, options?: { readonly acceptInstructorInvite?: boolean }): Promise<Result<void>>;
  /** Sends a Supabase email-change confirmation to the new address. */
  updateEmail?(newEmail: string): Promise<Result<void>>;
  /** Revokes every other refresh token/session for the current account. */
  signOutOthers?(): Promise<Result<void>>;
  /** Returns the verified TOTP factor when the signed-in session still needs aal2. */
  getPendingMfa?(): Promise<Result<{ readonly factorId: string } | null>>;
  /** Completes the MFA challenge and returns the upgraded session. */
  verifyMfaCode?(code: string): Promise<Result<AuthSession>>;
  /** Re-authenticated password change; port implementations must verify the current password. */
  changePassword?(currentPassword: string, newPassword: string): Promise<Result<void>>;
  exchangeAuthCode(callbackUrl: string): Promise<Result<AuthCallbackSession>>;
  signOut(options?: { readonly clearPendingOnConfirm?: boolean }): Promise<Result<void>>;
  deleteAccount(input: DeleteAccountInput): Promise<Result<void>>;
}

export interface CatalogRepository {
  listCategories(): Promise<Result<readonly Category[]>>;
  listCourses(query?: CourseListQuery): Promise<Result<PaginatedResult<CourseSummary>>>;
  getCourse(courseIdOrSlug: string): Promise<Result<CourseDetail>>;
  getLesson(courseId: CourseId, lessonId: LessonId): Promise<Result<LessonDetail>>;
}

export interface LearningRepository {
  enroll(input: { readonly courseId: CourseId; readonly operationId: OperationId }): Promise<Result<Enrollment>>;
  markLessonStarted(input: {
    readonly lessonId: LessonId;
    readonly operationId: OperationId;
  }): Promise<Result<LessonProgress>>;
  completeLesson(input: {
    readonly lessonId: LessonId;
    readonly operationId: OperationId;
    readonly courseId?: CourseId;
  }): Promise<Result<CompleteLessonOutcome>>;
  saveVideoPosition(input: {
    readonly lessonId: LessonId;
    readonly positionSeconds: number;
    readonly revision: number;
  }): Promise<Result<VideoCheckpoint>>;
}

export interface AssessmentRepository {
  getQuiz(quizId: QuizId): Promise<Result<QuizDetailDto>>;
  loadDraft(quizId: QuizId, quizVersion: number): Promise<Result<QuizDraft | null>>;
  saveDraft(draft: QuizDraft): Promise<Result<QuizDraft>>;
  clearDraft(quizId: QuizId, quizVersion: number): Promise<Result<void>>;
  submitQuiz(submission: CanonicalQuizSubmission): Promise<Result<SubmitQuizOutcome>>;
  readReceipt(clientAttemptId: ClientAttemptId): Promise<Result<VerifiedQuizReceipt | null>>;
}

/**
 * Course final assessment port (local authority). Optional so Supabase/BE paths can
 * adopt it separately; practice attempts never satisfy it.
 */
export interface FinalAssessmentPort {
  getCourseFinal(courseId: CourseId): Promise<Result<FinalAssessmentDetailDto | null>>;
  submitFinalAttempt(input: {
    readonly finalId: string;
    readonly finalVersion: number;
    readonly clientAttemptId: ClientAttemptId;
    readonly requestHash: string;
    readonly answers: Readonly<Record<string, QuizAnswerPayload>>;
  }): Promise<Result<FinalAttemptReceiptDto>>;
  readFinalReceipt(clientAttemptId: ClientAttemptId): Promise<Result<FinalAttemptReceiptDto | null>>;
  listMyFinalAttempts(): Promise<Result<readonly FinalAttemptSummaryDto[]>>;
  loadDraft?(quizId: QuizId, quizVersion: number): Promise<Result<QuizDraft | null>>;
  saveDraft?(draft: QuizDraft): Promise<Result<QuizDraft>>;
  clearDraft?(quizId: QuizId, quizVersion: number): Promise<Result<void>>;
}

export interface PersonalRepository {
  getProfile(): Promise<Result<UserProfile>>;
  updateProfile(input: UpdateProfileInput): Promise<Result<UserProfile>>;
  getPreferences(): Promise<Result<UserPreferences>>;
  updatePreferences(input: UpdatePreferencesInput): Promise<Result<UserPreferences>>;

  getProgressSummary(): Promise<Result<LearnerProgressSummary>>;
  getXpLedger(input?: {
    readonly cursor?: string | null;
    readonly limit?: number;
  }): Promise<Result<PaginatedResult<XpTransaction>>>;
  getStreakSummary(): Promise<Result<StreakSummary>>;

  listBookmarks(): Promise<Result<readonly BookmarkItem[]>>;
  setBookmark(input: SetBookmarkInput): Promise<Result<BookmarkItem>>;

  listStudyPlans(input: {
    readonly fromUtc: IsoUtcTimestamp;
    readonly toUtc: IsoUtcTimestamp;
  }): Promise<Result<readonly StudyPlanEvent[]>>;
  saveStudyPlan(input: SaveStudyPlanInput): Promise<Result<StudyPlanEvent>>;
  deleteStudyPlan(input: {
    readonly id: string;
    readonly expectedRevision: number;
    readonly operationId: OperationId;
  }): Promise<Result<void>>;

  listNotifications(input?: {
    readonly cursor?: string | null;
    readonly limit?: number;
  }): Promise<Result<PaginatedResult<AppNotification>>>;
  markNotificationRead(notificationId: string): Promise<Result<void>>;
  markAllNotificationsRead(): Promise<Result<void>>;
  registerDeviceToken(registration: DeviceTokenRegistration): Promise<Result<void>>;
  unregisterDeviceToken(installationId: string): Promise<Result<void>>;

  listDownloadEntitlements(courseId: CourseId): Promise<Result<readonly DownloadEntitlement[]>>;
}

/** Optional role-gated repository (creator/moderator/admin only). */
export interface StudioRepository {
  listManagedCourses(): Promise<Result<readonly CourseSummary[]>>;
  saveCourseDraft(draft: StudioCourseDraft): Promise<Result<CourseSummary>>;
  setCoursePublished(courseId: CourseId, published: boolean): Promise<Result<CourseSummary>>;
}

/** Durable local SQLite outbox port owned by D3 and consumed by B2/B3. */
export interface SyncOutboxPort {
  enqueue<TPayload>(input: OutboxEnqueueInput<TPayload>): Promise<Result<OutboxRecord<TPayload>>>;
  claimNextBatch(accountId: UserId, limit: number): Promise<Result<readonly OutboxRecord[]>>;
  recoverStaleInFlight(accountId: UserId, olderThanUtc: IsoUtcTimestamp): Promise<Result<number>>;
  markVerified(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly expectedRevision: number;
    readonly verifiedAtUtc: IsoUtcTimestamp;
  }): Promise<Result<void>>;
  markRetryable(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly errorCode: AppErrorCode;
    readonly nextRetryAtUtc: IsoUtcTimestamp;
  }): Promise<Result<void>>;
  markConflict(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly errorCode: AppErrorCode;
  }): Promise<Result<void>>;
  markTerminal(input: {
    readonly operationId: OperationId;
    readonly accountId: UserId;
    readonly errorCode: AppErrorCode;
  }): Promise<Result<void>>;
  getStatusSnapshot(accountId: UserId): Promise<Result<SyncStatusSnapshot>>;
  purgeAccountOutbox(accountId: UserId): Promise<Result<void>>;
}

/* -------------------------------------------------------------------------- */
/* R1: 4-Layer Cache Engine, .beun Packages & 11-State Download Ports         */
/* -------------------------------------------------------------------------- */

export interface CacheEngineFetchInput<T> {
  readonly cacheKey: string;
  readonly userScope: string;
  readonly entityId: string;
  readonly strategy: CacheStrategy;
  readonly ttlMs: number;
  readonly contentVersion?: number;
  readonly signal?: AbortSignal;
  readonly maxRetries?: number;
  readonly fetcher: (signal: AbortSignal) => Promise<Result<T>>;
  readonly readOfflineFallback?: () => Promise<Result<T> | null>;
}

export interface CacheEnginePort {
  fetch<T>(input: CacheEngineFetchInput<T>): Promise<Result<CacheReadResult<T>>>;
  getCached<T>(userScope: string, cacheKey: string): Promise<{ readonly data: T; readonly metadata: CacheMetadata } | null>;
  setCached<T>(input: {
    readonly cacheKey: string;
    readonly userScope: string;
    readonly entityId: string;
    readonly data: T;
    readonly ttlMs: number;
    readonly contentVersion?: number;
  }): Promise<CacheMetadata>;
  clearUserScope(userScope: string): Promise<number>;
  clearTemporaryCache(accountId?: UserId | null): Promise<ClearTemporaryCacheOutcome>;
}

export interface BeunPackageManagerPort {
  listInstalledPackages(accountId: UserId): Promise<readonly BeunInstalledPackage[]>;
  getInstalledPackage(accountId: UserId, courseId: CourseId): Promise<BeunInstalledPackage | null>;
  readCourseDetail(accountId: UserId, courseIdOrSlug: string): Promise<Result<CourseDetail>>;
  readLessonDetail(accountId: UserId, courseId: CourseId, lessonId: LessonId): Promise<Result<LessonDetail>>;
  readAsset(accountId: UserId, courseId: CourseId, assetPath: string): Promise<Result<Uint8Array>>;
  deleteCoursePackage(accountId: UserId, courseId: CourseId): Promise<Result<void>>;
}

export interface DownloadManagerPort {
  getPreferences(): DownloadPreferences;
  setPreferences(update: Partial<DownloadPreferences>): DownloadPreferences;
  getTask(accountId: UserId, courseId: CourseId): Promise<DownloadTaskRecord | null>;
  listTasks(accountId: UserId): Promise<readonly DownloadTaskRecord[]>;
  getState(accountId: UserId, courseId: CourseId): Promise<DownloadState>;
  pauseDownload(accountId: UserId, courseId: CourseId): Promise<Result<DownloadTaskRecord>>;
  resumeDownload(accountId: UserId, courseId: CourseId): Promise<Result<DownloadTaskRecord>>;
  cancelDownload(accountId: UserId, courseId: CourseId): Promise<Result<DownloadTaskRecord>>;
  retryDownload(accountId: UserId, courseId: CourseId): Promise<Result<DownloadTaskRecord>>;
  deleteCoursePackage(accountId: UserId, courseId: CourseId): Promise<Result<void>>;
  checkForUpdates(
    accountId: UserId,
    remoteVersions: Readonly<Record<CourseId, number>>,
  ): Promise<readonly DownloadTaskRecord[]>;
  reconcileOnStartup(accountId: UserId): Promise<DownloadReconciliationReport>;
}

export interface StorageManagerPort {
  getStorageBreakdown(accountId: UserId | null): Promise<StorageBreakdown>;
  clearTemporaryCache(accountId: UserId | null): Promise<ClearTemporaryCacheOutcome>;
}
