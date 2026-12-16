/**
 * Locked domain, DTO, 7-quiz-type, receipt, gamification, and outbox models for Beün Academy (v1.0.0).
 * Pure TypeScript — zero external package dependencies.
 */

import type { AppErrorCode } from './errors';

export const CONTRACT_VERSION = '1.0.0' as const;

/* -------------------------------------------------------------------------- */
/* Primitive Aliases                                                          */
/* -------------------------------------------------------------------------- */

export type UserId = string;
export type CourseId = string;
export type ModuleId = string;
export type LessonId = string;
export type QuizId = string;
export type QuestionId = string;
export type OptionId = string;
export type ClientAttemptId = string;
export type OperationId = string;
export type IsoUtcTimestamp = string;
export type IsoDateKey = string; // YYYY-MM-DD in user's configured timezone
export type IanaTimezone = string; // e.g. 'Europe/Istanbul'
export type Sha256Hex = string;

/* -------------------------------------------------------------------------- */
/* Auth, Access Policy, Profile & Preferences                                 */
/* -------------------------------------------------------------------------- */

export type UserRole = 'user' | 'instructor' | 'admin';
export type AccountStatus = 'active' | 'invited' | 'suspended' | 'disabled';

export type AccessPolicyMode = 'closed_staging' | 'university_domain' | 'open';

export interface AuthUser {
  readonly id: UserId;
  readonly email: string | null;
  readonly emailConfirmedAt: IsoUtcTimestamp | null;
  readonly createdAt?: IsoUtcTimestamp | null;
  readonly providers?: readonly string[];
}

export interface AuthSession {
  readonly user: AuthUser;
  readonly expiresAtUnixSeconds: number;
  readonly isOfflineCached: boolean;
  /** Present for local-authority sessions; remote Supabase sessions derive role from the profile. */
  readonly role?: UserRole;
  readonly displayName?: string;
}

export interface AuthCallbackSession extends AuthSession {
  readonly purpose?: 'password-recovery' | 'instructor-invite';
}

export interface SignInInput {
  readonly email: string;
  readonly password: string;
  readonly captchaToken?: string;
}

export interface SignUpInput {
  readonly email: string;
  readonly password: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly acceptTerms: boolean;
  readonly captchaToken?: string;
}

export interface SignUpOutcome {
  readonly requiresEmailVerification: boolean;
  readonly session: AuthSession | null;
}

export type AuthProviderId = 'google' | 'apple';

export interface PasswordResetInput {
  readonly email: string;
  readonly redirectUrl: string;
  readonly captchaToken?: string;
}

/**
 * Result of starting a code-based password recovery. `development` means the local
 * authority has no mail transport and returned the single-use code inline; `unavailable`
 * means delivery could not be performed and no code was disclosed.
 */
export interface PasswordRecoveryStart {
  readonly delivery: 'development' | 'unavailable';
  readonly code?: string;
}

export interface DeleteAccountInput {
  readonly reauthTokenOrPassword: string;
  readonly confirmationPhrase: string;
  readonly captchaToken?: string;
}

export interface UserProfile {
  readonly id: UserId;
  readonly firstName?: string | null;
  readonly lastName?: string | null;
  readonly instructorTitle?: string | null;
  readonly expertise?: string | null;
  readonly displayName: string | null;
  readonly username: string | null;
  readonly avatarId: string | null;
  readonly avatarUrl: string | null;
  readonly bio: string | null;
  readonly role: UserRole;
  readonly accountStatus?: AccountStatus;
  readonly onboardingCompleted: boolean;
  readonly onboardingStep: number;
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
}

/** Strict allowlist for client profile mutations. Role/XP are excluded. */
export interface UpdateProfileInput {
  readonly firstName?: string;
  readonly lastName?: string;
  readonly displayName?: string;
  readonly username?: string | null;
  readonly avatarId?: string | null;
  readonly avatarUrl?: string | null;
  readonly bio?: string | null;
  readonly onboardingCompleted?: boolean;
  readonly onboardingStep?: number;
}

export type ThemePreference = 'system' | 'light' | 'dark';

export interface UserPreferences {
  readonly profileId: UserId;
  readonly themePreference: ThemePreference;
  readonly language: string;
  readonly timezone: IanaTimezone;
  readonly dailyGoalMinutes: number;
  readonly weeklyGoalMinutes: number;
  readonly autoNextLesson: boolean;
  readonly defaultVideoSpeed: number;
  readonly readingTheme: 'system' | 'light' | 'dark' | 'sepia';
  readonly reduceTransparency: boolean;
  readonly hapticsEnabled: boolean;
  readonly liquidGlassMode: 'full' | 'reduced' | 'flat';
  readonly level: string | null;
  readonly interests: readonly string[];
  readonly reminderTime: string | null;
  readonly reminderDays: string;
  readonly remindersEnabled: boolean;
  readonly notifyCourseUpdates: boolean;
  readonly notifyAnnouncements?: boolean;
  readonly notifyNewCourses?: boolean;
  readonly notifyAchievements: boolean;
  readonly notifyMissions: boolean;
  readonly notifyWeeklySummary: boolean;
  readonly reduceMotion: boolean;
  readonly fontScale: number;
  readonly highContrast: boolean;
  readonly updatedAt: IsoUtcTimestamp;
}

export interface UpdatePreferencesInput {
  readonly themePreference?: ThemePreference;
  readonly language?: string;
  readonly timezone?: IanaTimezone;
  readonly dailyGoalMinutes?: number;
  readonly weeklyGoalMinutes?: number;
  readonly autoNextLesson?: boolean;
  readonly defaultVideoSpeed?: number;
  readonly readingTheme?: 'system' | 'light' | 'dark' | 'sepia';
  readonly reduceTransparency?: boolean;
  readonly hapticsEnabled?: boolean;
  readonly liquidGlassMode?: 'full' | 'reduced' | 'flat';
  readonly level?: string | null;
  readonly interests?: readonly string[];
  readonly reminderTime?: string | null;
  readonly reminderDays?: string;
  readonly remindersEnabled?: boolean;
  readonly notifyCourseUpdates?: boolean;
  readonly notifyAnnouncements?: boolean;
  readonly notifyNewCourses?: boolean;
  readonly notifyAchievements?: boolean;
  readonly notifyMissions?: boolean;
  readonly notifyWeeklySummary?: boolean;
  readonly reduceMotion?: boolean;
  readonly fontScale?: number;
  readonly highContrast?: boolean;
}

export interface DeviceTokenRegistration {
  readonly token: string;
  readonly platform: 'ios' | 'android';
  readonly installationId?: string;
  readonly provider?: 'expo' | 'fcm';
  readonly appVersion?: string | null;
}

/* -------------------------------------------------------------------------- */
/* Catalog, Curriculum & Lessons                                              */
/* -------------------------------------------------------------------------- */

export type CourseDifficulty = 'beginner' | 'intermediate' | 'advanced';
export type CourseSortOption = 'newest' | 'duration' | 'title' | 'liked';
export type LessonType = 'reading' | 'video' | 'quiz' | 'practice';
export type LessonCompletionRule = 'view' | 'quiz_pass';

export interface Category {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  readonly accent: string | null;
  readonly artworkKey: string | null;
  readonly position: number;
}

export interface CourseSummary {
  readonly id: CourseId;
  readonly slug: string;
  readonly categoryId: string | null;
  readonly category: Pick<Category, 'id' | 'slug' | 'name' | 'accent'> | null;
  readonly title: string;
  readonly subtitle: string | null;
  readonly description: string | null;
  readonly coverKey: string | null;
  readonly coverUrl: string | null;
  readonly difficulty: CourseDifficulty;
  readonly language: string;
  readonly estimatedMinutes: number | null;
  readonly skills: readonly string[];
  readonly published: boolean;
  readonly reviewStatus?: 'draft' | 'submitted' | 'changes_requested' | 'approved' | 'published' | 'archived';
  readonly reviewNote?: string | null;
  readonly reviewRevision?: number;
  readonly contentVersion: number;
  readonly moduleCount: number | null;
  readonly lessonCount: number | null;
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
}

export interface CourseModule {
  readonly id: ModuleId;
  readonly courseId: CourseId;
  readonly name: string;
  readonly description: string | null;
  readonly position: number;
  readonly completionRequirement: string;
}

export interface LessonSummary {
  readonly id: LessonId;
  readonly moduleId: ModuleId;
  readonly title: string;
  readonly type: LessonType;
  readonly estimatedMinutes: number | null;
  readonly objective: string | null;
  readonly blocksVersion: number;
  readonly completionRule: LessonCompletionRule;
  readonly preview: boolean;
  readonly position: number;
  readonly xpReward: number;
}

export type LessonBlock =
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'heading'; readonly level: number; readonly text: string }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'paragraph' | 'markdown'; readonly text: string }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'callout'; readonly title: string | null; readonly text: string }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'bullets'; readonly points: readonly string[] }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'steps'; readonly steps: readonly { readonly title: string; readonly description: string }[] }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'flashcards'; readonly cards: readonly { readonly id?: string; readonly front: string; readonly back: string }[] }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'code'; readonly language: string; readonly code: string; readonly filename: string | null }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'video'; readonly provider: string; readonly videoId: string | null; readonly uri: string | null; readonly caption: string | null }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'image'; readonly src: string; readonly alt: string; readonly caption: string | null }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'practice'; readonly objective: string; readonly requirements: readonly string[]; readonly deliverables: readonly string[] }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'key_concept'; readonly title: string | null; readonly text: string }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'warning'; readonly title: string | null; readonly text: string }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'quote'; readonly text: string; readonly author: string | null }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'quiz_link'; readonly quizId: QuizId; readonly title: string | null; readonly description: string | null }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'table'; readonly headers: readonly string[]; readonly rows: readonly (readonly string[])[]; readonly caption: string | null }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'expandable'; readonly title: string; readonly text: string }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'term'; readonly term: string; readonly definition: string }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'knowledge_check'; readonly question: string; readonly options: readonly { readonly label: string; readonly correct: boolean }[]; readonly explanation: string | null }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'predict'; readonly code: string; readonly language: string; readonly expectedOutput: string; readonly explanation: string | null }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'summary'; readonly points: readonly string[] }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'references'; readonly items: readonly { readonly title: string; readonly url: string }[] }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'comparison'; readonly leftTitle: string; readonly rightTitle: string; readonly rows: readonly { readonly label: string; readonly left: string; readonly right: string }[] }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'youtube'; readonly videoId: string; readonly title: string | null }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'resource'; readonly title: string; readonly uri: string; readonly description: string | null }
  | { readonly id: string; readonly lessonId: LessonId; readonly position: number; readonly type: 'unknown'; readonly rawType: string };

export interface LessonAsset {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly kind: string;
  readonly uri: string;
  readonly bytes: number | null;
  readonly checksum: string | null;
  readonly version: number;
}

export interface CourseDetail {
  readonly course: CourseSummary;
  readonly outcomes: readonly string[];
  readonly prerequisites: readonly string[];
  readonly targetAudience: string | null;
  readonly instructorName: string | null;
  readonly instructorTitle: string | null;
  readonly modules: readonly (CourseModule & { readonly lessons: readonly LessonSummary[] })[];
  readonly enrollment: Enrollment | null;
  readonly progress: CourseProgress | null;
  readonly completedLessonIds: readonly LessonId[];
  readonly bookmarked: boolean;
}

export interface LessonDetail {
  readonly course: CourseSummary;
  readonly module: CourseModule;
  readonly lesson: LessonSummary;
  readonly blocks: readonly LessonBlock[];
  readonly assets: readonly LessonAsset[];
  readonly progress: LessonProgress | null;
  readonly enrollment: Enrollment | null;
  readonly quiz: QuizSummaryDto | null;
  readonly previousLesson: { readonly id: LessonId; readonly title: string } | null;
  readonly nextLesson: { readonly id: LessonId; readonly title: string } | null;
}

export interface CourseListQuery {
  readonly query?: string;
  readonly category?: string;
  readonly difficulty?: CourseDifficulty;
  readonly sort?: CourseSortOption;
  readonly cursor?: string | null;
  readonly limit?: number;
}

export interface PaginatedResult<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
}

/* -------------------------------------------------------------------------- */
/* Learning Progress, Video & Notes                                           */
/* -------------------------------------------------------------------------- */

export interface Enrollment {
  readonly id: string;
  readonly profileId: UserId;
  readonly courseId: CourseId;
  readonly enrolledAt: IsoUtcTimestamp;
  readonly completedAt: IsoUtcTimestamp | null;
}

export type LessonProgressStatus = 'not_started' | 'in_progress' | 'completed';

export interface LessonProgress {
  readonly id: string;
  readonly profileId: UserId;
  readonly lessonId: LessonId;
  readonly courseId: CourseId;
  readonly status: LessonProgressStatus;
  readonly progressPercent: number;
  readonly positionSeconds: number;
  readonly revision: number;
  readonly startedAt: IsoUtcTimestamp | null;
  readonly completedAt: IsoUtcTimestamp | null;
  /** True only when the server RPC is not yet deployed (`PGRST202`/`42883`) and a local-only marker is returned. */
  readonly localOnly?: boolean;
}

export interface CourseProgress {
  readonly id: string;
  readonly profileId: UserId;
  readonly courseId: CourseId;
  readonly percent: number;
  readonly completedLessons: number;
  readonly totalLessons: number;
  readonly completedModules: number;
  readonly totalModules: number;
  readonly lastLessonId: LessonId | null;
  readonly lastActivityAt: IsoUtcTimestamp | null;
  readonly completedAt: IsoUtcTimestamp | null;
}

export interface CompleteLessonOutcome {
  readonly courseProgress: CourseProgress;
  readonly xpAwarded: number;
  readonly courseXpAwarded: number;
  readonly alreadyCompleted: boolean;
  readonly currentStreak: number;
}

export interface VideoCheckpoint {
  readonly lessonId: LessonId;
  readonly positionSeconds: number;
  readonly revision: number;
  readonly updatedAt: IsoUtcTimestamp;
}



/* -------------------------------------------------------------------------- */
/* Assessment: 7-Type Discriminated Union, Drafts & Verified Receipts         */
/* -------------------------------------------------------------------------- */

export const QUESTION_TYPES = [
  'single',
  'multiple',
  'boolean',
  'fill',
  'ordering',
  'matching',
  'image',
] as const;

export type QuestionType = (typeof QUESTION_TYPES)[number];

/** Public option DTO — strictly excludes is_correct, match_key, and fill answers. */
export interface PublicOptionDto {
  readonly id: OptionId;
  readonly questionId: QuestionId;
  readonly label: string;
  readonly position: number;
}

export interface ImageRegionPrompt {
  readonly regionId: string;
  readonly label: string;
  readonly shape: 'rect' | 'circle';
  /** Normalized 0..1 bounding display metadata for selectable zones (never secret truth). */
  readonly xNorm: number;
  readonly yNorm: number;
  readonly widthNorm: number;
  readonly heightNorm: number;
}

export type PublicQuestionDto =
  | {
      readonly id: QuestionId;
      readonly quizId: QuizId;
      readonly quizVersion: number;
      readonly type: 'single';
      readonly prompt: string;
      readonly points: number;
      readonly position: number;
      readonly options: readonly PublicOptionDto[];
    }
  | {
      readonly id: QuestionId;
      readonly quizId: QuizId;
      readonly quizVersion: number;
      readonly type: 'multiple';
      readonly prompt: string;
      readonly points: number;
      readonly position: number;
      readonly options: readonly PublicOptionDto[];
      readonly minSelections: number;
      readonly maxSelections: number;
    }
  | {
      readonly id: QuestionId;
      readonly quizId: QuizId;
      readonly quizVersion: number;
      readonly type: 'boolean';
      readonly prompt: string;
      readonly points: number;
      readonly position: number;
      readonly options: readonly PublicOptionDto[];
    }
  | {
      readonly id: QuestionId;
      readonly quizId: QuizId;
      readonly quizVersion: number;
      readonly type: 'fill';
      readonly prompt: string;
      readonly points: number;
      readonly position: number;
      readonly placeholder: string | null;
      readonly maxLength: number;
      readonly caseSensitive: boolean;
      readonly normalizationPolicyVersion: 'tr-nfc-v1';
    }
  | {
      readonly id: QuestionId;
      readonly quizId: QuizId;
      readonly quizVersion: number;
      readonly type: 'ordering';
      readonly prompt: string;
      readonly points: number;
      readonly position: number;
      readonly items: readonly PublicOptionDto[];
    }
  | {
      readonly id: QuestionId;
      readonly quizId: QuizId;
      readonly quizVersion: number;
      readonly type: 'matching';
      readonly prompt: string;
      readonly points: number;
      readonly position: number;
      readonly prompts: readonly PublicOptionDto[];
      readonly targetLabels: readonly string[];
    }
  | {
      readonly id: QuestionId;
      readonly quizId: QuizId;
      readonly quizVersion: number;
      readonly type: 'image';
      readonly prompt: string;
      readonly points: number;
      readonly position: number;
      readonly imageUrl: string;
      readonly imageAlt: string;
      readonly aspectRatio: number;
      readonly selectionMode: 'point' | 'region';
      readonly regions: readonly ImageRegionPrompt[];
    };

export interface QuizSummaryDto {
  readonly id: QuizId;
  readonly lessonId: LessonId | null;
  readonly courseId: CourseId;
  readonly title: string;
  readonly description: string | null;
  readonly version: number;
  readonly questionCount: number;
  readonly timeLimitSeconds: number | null;
  readonly passPercent: number;
  readonly xpReward: number;
  readonly position: number;
}

export interface QuizDetailDto {
  readonly quiz: QuizSummaryDto;
  readonly questions: readonly PublicQuestionDto[];
}

/** Course-level final assessment, distinct from module quiz lessons. */
export interface FinalAssessmentSummaryDto {
  readonly id: string;
  readonly courseId: CourseId;
  readonly title: string;
  readonly description: string | null;
  readonly version: number;
  readonly questionCount: number;
  readonly timeLimitSeconds: number | null;
  readonly passPercent: number;
}

/**
 * Final question DTOs reuse the public quiz question shape. Their `quizId` field
 * carries the final assessment id (the id is opaque to renderers).
 */
export interface FinalAssessmentDetailDto {
  readonly final: FinalAssessmentSummaryDto;
  readonly questions: readonly PublicQuestionDto[];
}

export interface FinalAttemptSummaryDto {
  readonly attemptId: string;
  readonly finalId: string;
  readonly courseId: CourseId;
  readonly title: string;
  readonly courseTitle?: string;
  readonly finalTitle?: string;
  readonly percent: number;
  readonly passed: boolean;
  readonly submittedAt: IsoUtcTimestamp;
}

/** Verified final-attempt receipt with per-question explanations for graded attempts. */
export interface FinalAttemptReceiptDto {
  readonly attemptId: string;
  readonly clientAttemptId: ClientAttemptId;
  readonly finalId: string;
  readonly finalVersion: number;
  readonly accountId: UserId;
  readonly requestHash: Sha256Hex;
  readonly score: number;
  readonly maxScore: number;
  readonly percent: number;
  readonly passPercent: number;
  readonly passed: boolean;
  readonly verifiedAt: IsoUtcTimestamp;
  readonly outcomes: readonly QuestionGradingOutcome[];
}

export type ImageSelectionAnswer =
  | { readonly kind: 'point'; readonly xNorm: number; readonly yNorm: number }
  | { readonly kind: 'region'; readonly regionId: string };

export type QuizAnswerPayload =
  | { readonly type: 'single'; readonly selectedOptionId: OptionId }
  | { readonly type: 'multiple'; readonly selectedOptionIds: readonly OptionId[] }
  | { readonly type: 'boolean'; readonly selectedOptionId: OptionId }
  | { readonly type: 'fill'; readonly text: string }
  | { readonly type: 'ordering'; readonly orderedOptionIds: readonly OptionId[] }
  | { readonly type: 'matching'; readonly pairs: Readonly<Record<OptionId, string>> }
  | { readonly type: 'image'; readonly selection: ImageSelectionAnswer };

export type QuizAttemptState =
  | 'DRAFT'
  | 'READY'
  | 'SUBMITTING'
  | 'PENDING_REMOTE'
  | 'VERIFIED'
  | 'ERROR'
  | 'REJECTED';

export interface QuizDraft {
  readonly accountId: UserId;
  readonly quizId: QuizId;
  readonly quizVersion: number;
  readonly clientAttemptId: ClientAttemptId;
  readonly state: QuizAttemptState;
  readonly answers: Readonly<Record<QuestionId, QuizAnswerPayload>>;
  readonly updatedAt: IsoUtcTimestamp;
}

export interface CanonicalQuizSubmission {
  readonly accountId: UserId;
  readonly quizId: QuizId;
  readonly quizVersion: number;
  readonly clientAttemptId: ClientAttemptId;
  readonly requestHash: Sha256Hex;
  readonly answers: Readonly<Record<QuestionId, QuizAnswerPayload>>;
}

export interface QuestionGradingOutcome {
  readonly questionId: QuestionId;
  readonly correct: boolean;
  readonly pointsAwarded: number;
  readonly maxPoints: number;
  /** Explanation revealed only after authoritative grading per quiz policy. */
  readonly explanation: string | null;
}

export interface VerifiedQuizReceipt {
  readonly attemptId: string;
  readonly clientAttemptId: ClientAttemptId;
  readonly accountId: UserId;
  readonly quizId: QuizId;
  readonly quizVersion: number;
  readonly requestHash: Sha256Hex;
  readonly score: number;
  readonly maxScore: number;
  readonly percent: number;
  readonly passPercent: number;
  readonly passed: boolean;
  readonly xpAwarded: number;
  readonly lessonCompleted: boolean;
  readonly verifiedAt: IsoUtcTimestamp;
  readonly outcomes: readonly QuestionGradingOutcome[];
}

export type SubmitQuizOutcome =
  | { readonly status: 'VERIFIED'; readonly receipt: VerifiedQuizReceipt }
  | { readonly status: 'PENDING_REMOTE'; readonly clientAttemptId: ClientAttemptId; readonly operationId: OperationId };

/* -------------------------------------------------------------------------- */
/* Gamification: XP, Levels, Streaks, Missions & Achievements                 */
/* -------------------------------------------------------------------------- */

export interface XpTransaction {
  readonly id: string;
  readonly profileId: UserId;
  readonly eventKey: string;
  readonly amount: number;
  readonly reason: string | null;
  readonly courseId: CourseId | null;
  readonly createdAt: IsoUtcTimestamp;
}

export interface UserLevel {
  readonly profileId: UserId;
  readonly level: number;
  readonly totalXp: number;
  readonly title: string;
  readonly updatedAt: IsoUtcTimestamp;
}

export interface StreakDay {
  readonly id: string;
  readonly profileId: UserId;
  readonly day: IsoDateKey;
  readonly minutes: number;
  readonly lessonsCompleted: number;
  readonly xpEarned: number;
  readonly goalMet: boolean;
}

export interface StreakSummary {
  readonly currentStreak: number;
  readonly longestStreak: number;
  readonly timezone: IanaTimezone;
  readonly weeklyDays: readonly StreakDay[];
}

export interface Mission {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly description: string | null;
  readonly type: string;
  readonly target: number;
  readonly xpReward: number;
  readonly icon: string | null;
  readonly active: boolean;
  readonly period: 'daily' | 'weekly';
}

export interface MissionProgress {
  readonly id: string;
  readonly profileId: UserId;
  readonly missionId: string;
  readonly progress: number;
  readonly completed: boolean;
  readonly completedAt: IsoUtcTimestamp | null;
}

export interface Achievement {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly description: string | null;
  readonly icon: string | null;
  readonly conditionType: string;
  readonly conditionTarget: number;
  readonly xpReward: number;
  readonly tier: string;
}

export interface UserAchievement {
  readonly id: string;
  readonly profileId: UserId;
  readonly achievementId: string;
  readonly unlockedAt: IsoUtcTimestamp;
}

export interface LearnerProgressSummary {
  readonly level: UserLevel;
  readonly streak: StreakSummary;
  readonly totalMinutesLast30Days: number;
  readonly missions: readonly (Mission & { readonly progress: MissionProgress | null })[];
  readonly achievements: readonly (Achievement & { readonly unlockedAt: IsoUtcTimestamp | null })[];
}

/* -------------------------------------------------------------------------- */
/* Personal: Bookmarks, Calendar, Notifications, Downloads, Optional Studio   */
/* -------------------------------------------------------------------------- */

export interface BookmarkItem {
  readonly id: string;
  readonly profileId: UserId;
  readonly itemType: 'course' | 'lesson';
  readonly itemId: string;
  readonly bookmarked: boolean;
  readonly revision: number;
  readonly updatedAt: IsoUtcTimestamp;
}

export interface SetBookmarkInput {
  readonly itemType: 'course' | 'lesson';
  readonly itemId: string;
  readonly desiredState: boolean;
  readonly expectedRevision: number;
  readonly operationId: OperationId;
}

export type StudyPlanStatus = 'planned' | 'completed' | 'cancelled';

export interface StudyPlanEvent {
  readonly id: string;
  readonly profileId: UserId;
  readonly title: string;
  readonly notes: string | null;
  readonly courseId: CourseId | null;
  readonly lessonId: LessonId | null;
  readonly startsAtUtc: IsoUtcTimestamp;
  readonly durationMinutes: number;
  readonly timezone: IanaTimezone;
  readonly status: StudyPlanStatus;
  readonly revision: number;
  readonly deletedAt: IsoUtcTimestamp | null;
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
}

export interface SaveStudyPlanInput {
  readonly id?: string;
  readonly title: string;
  readonly notes?: string | null;
  readonly courseId?: CourseId | null;
  readonly lessonId?: LessonId | null;
  readonly startsAtUtc: IsoUtcTimestamp;
  readonly durationMinutes: number;
  readonly timezone: IanaTimezone;
  readonly status: StudyPlanStatus;
  readonly expectedRevision: number;
  readonly operationId: OperationId;
}

export interface AppNotification {
  readonly id: string;
  readonly profileId: UserId;
  readonly title: string;
  readonly body: string | null;
  readonly kind: string;
  readonly screenRoute: string | null;
  readonly read: boolean;
  readonly createdAt: IsoUtcTimestamp;
  readonly readAt: IsoUtcTimestamp | null;
}

export interface DownloadEntitlement {
  readonly assetId: string;
  readonly lessonId: LessonId;
  readonly version: number;
  readonly checksum: string | null;
  readonly bytes: number | null;
  readonly signedUrl: string;
  readonly expiresAt: IsoUtcTimestamp;
}

export interface StudioCourseDraft {
  readonly id?: CourseId;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly description: string | null;
  readonly categoryId: string | null;
  readonly difficulty: CourseDifficulty;
  readonly published: boolean;
  readonly contentVersion: number;
}

/* -------------------------------------------------------------------------- */
/* SQLite Durable Outbox Contract (D3)                                        */
/* -------------------------------------------------------------------------- */

export const OUTBOX_STATUSES = [
  'PENDING',
  'IN_FLIGHT',
  'RETRYABLE',
  'CONFLICT',
  'TERMINAL',
  'VERIFIED',
] as const;

export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export type OutboxOperationKind =
  | 'enroll'
  | 'lesson_start'
  | 'lesson_complete'
  | 'video_position'
  | 'note_upsert'
  | 'note_delete'
  | 'quiz_submit'
  | 'bookmark_set'
  | 'plan_upsert'
  | 'plan_delete'
  | 'study_minutes';

export interface OutboxRecord<TPayload = unknown> {
  readonly operationId: OperationId;
  readonly accountId: UserId;
  readonly entityId: string;
  readonly kind: OutboxOperationKind;
  readonly payload: TPayload;
  readonly payloadHash: Sha256Hex;
  readonly revision: number;
  readonly createdAt: IsoUtcTimestamp;
  readonly status: OutboxStatus;
  readonly attemptCount: number;
  readonly nextRetryAt: IsoUtcTimestamp | null;
  readonly lastErrorCode: AppErrorCode | null;
  readonly dependsOnOperationId: OperationId | null;
}

export interface OutboxEnqueueInput<TPayload = unknown> {
  readonly operationId: OperationId;
  readonly accountId: UserId;
  readonly entityId: string;
  readonly kind: OutboxOperationKind;
  readonly payload: TPayload;
  readonly payloadHash: Sha256Hex;
  readonly revision: number;
  readonly dependsOnOperationId?: OperationId | null;
}

export interface SyncStatusSnapshot {
  readonly accountId: UserId;
  readonly pendingCount: number;
  readonly inFlightCount: number;
  readonly conflictCount: number;
  readonly terminalErrorCount: number;
  readonly lastSyncedAt: IsoUtcTimestamp | null;
}

/* -------------------------------------------------------------------------- */
/* R1: 4-Layer Cache Engine, .beun Package Format & 11-State Download Models  */
/* -------------------------------------------------------------------------- */

export type CacheLayer = 'L1' | 'L2' | 'L3' | 'L4';

export type CacheStrategy = 'stale-while-revalidate' | 'network-first' | 'cache-first';

export type CacheSyncState = 'fresh' | 'stale' | 'offline' | 'pending_sync';

export interface CacheMetadata {
  readonly cacheKey: string;
  readonly userScope: string;
  readonly entityId: string;
  readonly contentVersion: number;
  readonly updatedAt: IsoUtcTimestamp;
  readonly expiresAt: IsoUtcTimestamp;
  readonly lastAccessedAt: IsoUtcTimestamp;
  readonly byteSize: number;
  readonly syncState: CacheSyncState;
  readonly layer: CacheLayer;
}

export interface CacheReadResult<T> {
  readonly data: T;
  readonly source: 'network' | CacheLayer;
  readonly metadata: CacheMetadata;
  readonly stale: boolean;
  readonly revalidating: boolean;
}

export const BEUN_PACKAGE_FORMAT = 'BEUN' as const;
export const BEUN_PACKAGE_SCHEMA_VERSION = '1.0.0' as const;
export const BEUN_READER_VERSION = '1.0.0' as const;

export type BeunAssetKind = 'image' | 'diagram' | 'material';

export interface BeunPackageAssetEntry {
  readonly id: string;
  readonly path: string;
  readonly kind: BeunAssetKind;
  readonly mimeType: string;
  readonly bytes: number;
  readonly sha256: Sha256Hex;
  readonly lessonId: LessonId | null;
}

export interface BeunPackageLessonIndexEntry {
  readonly lessonId: LessonId;
  readonly moduleId: ModuleId;
  readonly path: string;
  readonly title: string;
  readonly type: LessonType;
  readonly blocksVersion: number;
  readonly bytes: number;
  readonly sha256: Sha256Hex;
}

export interface BeunPackageChecksums {
  readonly algorithm: 'SHA-256';
  readonly files: Readonly<Record<string, Sha256Hex>>;
}

export interface BeunPackageManifest {
  readonly format: typeof BEUN_PACKAGE_FORMAT;
  readonly schemaVersion: string;
  readonly minimumReaderVersion: string;
  readonly packageId: string;
  readonly courseId: CourseId;
  readonly courseSlug: string;
  readonly courseTitle: string;
  readonly contentVersion: number;
  readonly createdAt: IsoUtcTimestamp;
  readonly totalBytes: number;
  readonly lessonCount: number;
  readonly assetCount: number;
  readonly requiresEnrollment: boolean;
  readonly allowedAccountId: UserId | null;
  readonly checksumsPath: string;
  readonly coursePath: string;
  readonly lessons: readonly BeunPackageLessonIndexEntry[];
  readonly assets: readonly BeunPackageAssetEntry[];
  readonly manifestSha256: Sha256Hex;
}

export interface BeunPackageCoursePayload {
  readonly course: CourseSummary;
  readonly outcomes: readonly string[];
  readonly prerequisites: readonly string[];
  readonly targetAudience: string | null;
  readonly instructorName: string | null;
  readonly instructorTitle: string | null;
  readonly modules: readonly (CourseModule & { readonly lessons: readonly LessonSummary[] })[];
}

export interface BeunPackageLessonPayload {
  readonly course: CourseSummary;
  readonly module: CourseModule;
  readonly lesson: LessonSummary;
  readonly blocks: readonly LessonBlock[];
  readonly assets: readonly LessonAsset[];
  readonly quiz: QuizSummaryDto | null;
  readonly previousLesson: { readonly id: LessonId; readonly title: string } | null;
  readonly nextLesson: { readonly id: LessonId; readonly title: string } | null;
}

export const DOWNLOAD_STATES = [
  'NOT_DOWNLOADED',
  'QUEUED',
  'DOWNLOADING',
  'PAUSED',
  'VERIFYING',
  'INSTALLING',
  'READY',
  'UPDATE_AVAILABLE',
  'FAILED',
  'CANCELLED',
  'DELETING',
] as const;

export type DownloadState = (typeof DOWNLOAD_STATES)[number];

export interface BeunInstalledPackage {
  readonly packageId: string;
  readonly accountId: UserId;
  readonly courseId: CourseId;
  readonly courseSlug: string;
  readonly title: string;
  readonly contentVersion: number;
  readonly fileName: string;
  readonly localUri: string;
  readonly manifestUri: string;
  readonly totalBytes: number;
  readonly lessonCount: number;
  readonly installedAt: IsoUtcTimestamp;
  readonly lastAccessedAt: IsoUtcTimestamp;
  readonly manifestSha256: Sha256Hex;
  readonly etag: string | null;
  readonly requiresEnrollment: boolean;
  readonly state: DownloadState;
  readonly remoteVersionAvailable: number | null;
}

export interface DownloadTaskRecord {
  readonly courseId: CourseId;
  readonly accountId: UserId;
  readonly packageId: string;
  readonly contentVersion: number;
  readonly state: DownloadState;
  readonly bytesDownloaded: number;
  readonly totalBytes: number | null;
  readonly progressRatio: number;
  readonly etag: string | null;
  readonly sourceUrl: string | null;
  readonly stagingPath: string | null;
  readonly targetFileName: string | null;
  readonly wifiOnly: boolean;
  readonly errorCode: AppErrorCode | null;
  readonly errorMessage: string | null;
  readonly createdAt: IsoUtcTimestamp;
  readonly updatedAt: IsoUtcTimestamp;
}

export interface DownloadPreferences {
  readonly wifiOnly: boolean;
  readonly minFreeSpaceBufferBytes: number;
}

export interface DownloadReconciliationReport {
  readonly accountId: UserId;
  readonly interruptedMovedToPaused: number;
  readonly interruptedMovedToFailed: number;
  readonly missingPackagesMarkedFailed: number;
  readonly orphanedStagingRemoved: number;
  readonly completedDeletions: number;
  readonly verifiedReadyCount: number;
}

export interface DownloadedCourseStorageItem {
  readonly courseId: CourseId;
  readonly courseSlug: string;
  readonly title: string;
  readonly packageId: string;
  readonly contentVersion: number;
  readonly remoteVersionAvailable: number | null;
  readonly updateAvailable: boolean;
  readonly totalBytes: number;
  readonly lessonCount: number;
  readonly state: DownloadState;
  readonly installedAt: IsoUtcTimestamp;
  readonly lastAccessedAt: IsoUtcTimestamp;
}

export interface StorageBreakdown {
  readonly totalAppBytes: number;
  readonly packagesBytes: number;
  readonly temporaryCacheBytes: number;
  readonly l3ImageCacheBytes: number;
  readonly l3MediaCacheBytes: number;
  readonly l2DatabaseBytes: number;
  readonly stagingAndPartialBytes: number;
  readonly availableDiskBytes: number | null;
  readonly totalDiskBytes: number | null;
  readonly downloadedCourseCount: number;
  readonly downloadedLessonCount: number;
  readonly downloadedCourses: readonly DownloadedCourseStorageItem[];
}

export interface ClearTemporaryCacheOutcome {
  readonly clearedL1Entries: number;
  readonly clearedL3Files: number;
  readonly clearedDownloadTempFiles: number;
  readonly freedBytes: number;
  readonly preservedPackagesCount: number;
  readonly preservedPendingOutboxCount: number;
}
