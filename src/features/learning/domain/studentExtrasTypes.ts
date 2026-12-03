export type LearningPathLevel = 'beginner' | 'intermediate' | 'advanced';

export interface LearningPathSummary {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string;
  readonly description: string;
  readonly purpose: string;
  readonly audience: string;
  readonly prerequisites: readonly string[];
  readonly skills: readonly string[];
  readonly nextSteps: string;
  readonly level: LearningPathLevel;
  readonly estimatedMinutes: number;
  readonly position: number;
  readonly courseCount: number;
  readonly completedCourses: number;
  readonly enrolled: boolean;
  readonly percent: number;
}

export interface LearningPathCourse {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly subtitle: string;
  readonly coverKey: string | null;
  readonly difficulty: string;
  readonly estimatedMinutes: number;
  readonly category: { readonly slug: string; readonly name: string };
  readonly completedLessons: number;
  readonly totalLessons: number;
  readonly percent: number;
  readonly completed: boolean;
}

export interface LearningPathDetail extends LearningPathSummary {
  readonly enrollmentStatus: 'active' | 'completed' | null;
  readonly courses: readonly LearningPathCourse[];
}

export interface MyLearningPath extends LearningPathSummary {
  readonly enrollmentStatus: 'active' | 'completed';
  readonly enrolledAt: string;
}

export interface MiniProjectProgress {
  readonly checkedIndexes: readonly number[];
  readonly completed: boolean;
  readonly updatedAt: string | null;
}

export interface MiniProject {
  readonly id: string;
  readonly courseId: string;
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
  readonly checklist: readonly string[];
  /** Only present in detail responses. */
  readonly solutionCode?: string;
  readonly solutionLanguage?: string;
  readonly progress: MiniProjectProgress;
}

export const CONTENT_REPORT_CATEGORIES = [
  'wrong_info',
  'typo',
  'video',
  'code',
  'quiz',
  'media',
  'other',
] as const;

export type ContentReportCategory = (typeof CONTENT_REPORT_CATEGORIES)[number];

export interface ContentReportInput {
  readonly category: ContentReportCategory;
  readonly message: string;
  readonly courseId?: string;
  readonly lessonId?: string;
  readonly quizId?: string;
  readonly blockId?: string;
}

export interface CourseCompletionRequirement {
  readonly key: string;
  readonly label: string;
  readonly done: boolean;
  readonly detail: string | null;
}

export interface CourseCompletionDto {
  readonly courseId: string;
  readonly courseTitle: string;
  readonly courseSlug: string;
  readonly completed: boolean;
  readonly completedAt: string | null;
  readonly percent: number;
  readonly lessonsCompleted: number;
  readonly lessonsTotal: number;
  readonly quizzesPassed: number;
  readonly quizzesTotal: number;
  readonly projectsCompleted: number;
  readonly projectsTotal: number;
  readonly final: {
    readonly id: string;
    readonly title: string;
    readonly passPercent: number;
    readonly percent: number | null;
    readonly passed: boolean;
  } | null;
  readonly finalRequired: boolean;
  readonly requirements: readonly CourseCompletionRequirement[];
  readonly nextCourse: { readonly id: string; readonly slug: string; readonly title: string } | null;
}
