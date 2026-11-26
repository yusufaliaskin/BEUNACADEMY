/**
 * Locked repository & sync port interfaces for Beün Academy (v1.0.0).
 * Pure TypeScript — zero external package dependencies.
 */

import type { AppErrorCode, Result } from './errors';
import type {
  AppNotification,
  AuthSession,
  BookmarkItem,
  CanonicalQuizSubmission,
  Category,
  ClientAttemptId,
  CompleteLessonOutcome,
  CourseDetail,
  CourseId,
  CourseListQuery,
  CourseSummary,
  DeleteAccountInput,
  DeviceTokenRegistration,
  DownloadEntitlement,
  Enrollment,
  IsoUtcTimestamp,
  LearnerProgressSummary,
  LearningNote,
  LessonDetail,
  LessonId,
  OperationId,
  OutboxEnqueueInput,
  OutboxRecord,
  PaginatedResult,
  PasswordResetInput,
  QuizDetailDto,
  QuizDraft,
  QuizId,
  SaveStudyPlanInput,
  SetBookmarkInput,
  SignInInput,
  SignUpInput,
  SignUpOutcome,
  StreakSummary,
  StudioCourseDraft,
  StudyMinutesOutcome,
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
  onAuthStateChange(listener: (session: AuthSession | null) => void): () => void;
  signInWithPassword(input: SignInInput): Promise<Result<AuthSession>>;
  signUp(input: SignUpInput): Promise<Result<SignUpOutcome>>;
  requestPasswordReset(input: PasswordResetInput): Promise<Result<void>>;
  updatePassword(newPassword: string): Promise<Result<void>>;
  exchangeAuthCode(callbackUrl: string): Promise<Result<AuthSession>>;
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
  markLessonStarted(input: { readonly lessonId: LessonId; readonly operationId: OperationId }): Promise<Result<void>>;
  completeLesson(input: {
    readonly lessonId: LessonId;
    readonly operationId: OperationId;
  }): Promise<Result<CompleteLessonOutcome>>;
  saveVideoPosition(input: {
    readonly lessonId: LessonId;
    readonly positionSeconds: number;
    readonly revision: number;
  }): Promise<Result<VideoCheckpoint>>;
  listNotes(lessonId: LessonId): Promise<Result<readonly LearningNote[]>>;
  saveNote(input: {
    readonly noteId?: string;
    readonly lessonId: LessonId;
    readonly body: string;
    readonly expectedRevision: number;
    readonly operationId: OperationId;
  }): Promise<Result<LearningNote>>;
  deleteNote(input: {
    readonly noteId: string;
    readonly expectedRevision: number;
    readonly operationId: OperationId;
  }): Promise<Result<void>>;
  recordStudyMinutes(input: {
    readonly minutes: number;
    readonly operationId: OperationId;
  }): Promise<Result<StudyMinutesOutcome>>;
}

export interface AssessmentRepository {
  getQuiz(quizId: QuizId): Promise<Result<QuizDetailDto>>;
  loadDraft(quizId: QuizId, quizVersion: number): Promise<Result<QuizDraft | null>>;
  saveDraft(draft: QuizDraft): Promise<Result<QuizDraft>>;
  clearDraft(quizId: QuizId, quizVersion: number): Promise<Result<void>>;
  submitQuiz(submission: CanonicalQuizSubmission): Promise<Result<SubmitQuizOutcome>>;
  readReceipt(clientAttemptId: ClientAttemptId): Promise<Result<VerifiedQuizReceipt | null>>;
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
  unregisterDeviceToken(token: string): Promise<Result<void>>;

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
