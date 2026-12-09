// Shared Admin Studio DTOs (Supabase provider contract).

import type { CourseSummary } from '@/contracts/models';

export interface StudioMaterial {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly description: string | null;
}

export interface StudioQuizSummary {
  readonly id: string;
  readonly title: string;
  readonly passPercent: number;
  readonly questionCount: number;
}

export interface StudioLesson {
  readonly blocksVersion?: number;
  readonly id: string;
  readonly title: string;
  readonly type: string;
  readonly position: number;
  readonly preview: boolean;
  readonly body: string;
  readonly youtubeUrl: string | null;
  readonly materials: readonly StudioMaterial[];
  readonly quiz: StudioQuizSummary | null;
}

export interface StudioStudent {
  readonly id: string;
  readonly displayName: string;
  readonly email: string;
  readonly role: string;
  readonly enrollments: number;
  readonly completedLessons: number;
  readonly quizAttempts: number;
  readonly lastActivityAt: string | null;
}

export interface StudioAuditEntry {
  readonly id: string;
  readonly actorProfileId: string | null;
  readonly actorName: string | null;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string | null;
  readonly createdAt: string;
}

export interface StudioVersion {
  readonly id: string;
  readonly version: number;
  readonly createdBy: string | null;
  readonly createdAt: string;
}

export interface StudioAnnouncement {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly audience: 'all' | 'students' | 'admins';
  readonly published: boolean;
  readonly publishAt: string;
  readonly createdAt: string;
}

export interface StudioLearningPath {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string;
  readonly description: string;
  readonly level: string;
  readonly published: boolean;
  readonly position: number;
  readonly estimatedMinutes: number;
  readonly courses: readonly { readonly id: string; readonly title: string }[];
}

export interface StudioLessonBlock {
  readonly id?: string;
  readonly type: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface StudioLessonEditor {
  readonly blocksVersion?: number;
  readonly lessonId: string;
  readonly title: string;
  readonly blocks: readonly StudioLessonBlock[];
}

export interface StudioMiniProject {
  readonly id: string;
  readonly courseId: string;
  readonly courseTitle: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly level: string;
  readonly estimatedMinutes: number;
  readonly goals: readonly string[];
  readonly requirements: readonly string[];
  readonly steps: readonly { readonly title: string; readonly description: string }[];
  readonly starterCode: string;
  readonly starterLanguage: string;
  readonly hints: readonly string[];
  readonly expectedOutput: string;
  readonly solutionCode: string;
  readonly solutionLanguage: string;
  readonly checklist: readonly string[];
  readonly published: boolean;
}

export interface StudioContentReport {
  readonly id: string;
  readonly category: string;
  readonly message: string;
  readonly status: string;
  readonly resolutionNote: string | null;
  readonly courseId: string | null;
  readonly lessonId: string | null;
  readonly quizId: string | null;
  readonly reporterName: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StudioQuizQuestionDetail {
  readonly id: string;
  readonly type: string;
  readonly prompt: string;
  readonly points: number;
  readonly explanation: string;
  readonly options: readonly { readonly label: string; readonly isCorrect: boolean; readonly matchKey: string | null }[];
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface StudioQuizDetail {
  readonly quiz: { readonly id: string; readonly title: string; readonly passPercent: number } | null;
  readonly questions: readonly StudioQuizQuestionDetail[];
}

export interface StudioFinalSummary {
  readonly id: string;
  readonly courseId: string;
  readonly title: string;
  readonly description: string | null;
  readonly version: number;
  readonly passPercent: number;
  readonly timeLimitSeconds: number | null;
  readonly published: boolean;
  readonly questionCount: number;
}

export interface StudioFinalDetail {
  readonly final: Omit<StudioFinalSummary, 'questionCount'>;
  readonly questions: readonly StudioQuizQuestionDetail[];
}

export interface StudioQuizQuestionInput {
  readonly type: 'single' | 'multiple' | 'boolean' | 'fill' | 'ordering' | 'matching' | 'image';
  readonly prompt: string;
  readonly points?: number;
  readonly explanation?: string;
  readonly options?: readonly string[];
  readonly correctIndexes?: readonly number[];
  readonly accepted?: readonly string[];
  readonly caseSensitive?: boolean;
  readonly placeholder?: string;
  readonly pairs?: readonly { readonly left: string; readonly right: string }[];
  readonly imageUrl?: string;
  readonly imageAlt?: string;
  readonly aspectRatio?: number;
  readonly regions?: readonly {
    readonly regionId: string;
    readonly label: string;
    readonly shape: 'rect' | 'circle';
    readonly xNorm: number;
    readonly yNorm: number;
    readonly widthNorm: number;
    readonly heightNorm: number;
    readonly isCorrect: boolean;
  }[];
}

export interface StudioModule {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly position: number;
  readonly lessons: readonly StudioLesson[];
}

export interface StudioCourseDetail {
  readonly course: CourseSummary;
  readonly outcomes?: readonly string[];
  readonly prerequisites?: readonly string[];
  readonly policy: { readonly requiresProjects: boolean; readonly minQuizPercent: number; readonly requiresFinal: boolean };
  readonly modules: readonly StudioModule[];
}

export interface StudioAnalytics {
  readonly courses: number;
  readonly publishedCourses: number;
  readonly modules: number;
  readonly lessons: number;
  readonly quizzes: number;
  readonly questions: number;
  readonly enrollments: number;
  readonly completedLessons: number;
  readonly quizAttempts: number;
  readonly finalAttempts: number;
  readonly supportRequests: number;
  readonly courseLikes: number;
  readonly bookmarks: number;
  readonly unreadNotifications: number;
}

export interface StudioCategory {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly accent: string;
  readonly artworkKey: string;
  readonly position: number;
}

export interface StudioReviewItem {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly ownerId: string | null;
  readonly submittedAt: string | null;
  readonly reviewStatus: 'draft' | 'submitted' | 'changes_requested' | 'approved' | 'published' | 'archived';
  readonly reviewNote: string | null;
  readonly reviewRevision?: number;
}

export type StudioReviewDecision = 'approve' | 'request_changes' | 'reject' | 'publish' | 'archive';
