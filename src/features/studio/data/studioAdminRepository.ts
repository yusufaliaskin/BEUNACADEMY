import type { Result } from '@/contracts/errors';
import type { CourseDifficulty, CourseId, CourseSummary, StudioCourseDraft } from '@/contracts/models';
import type {
  StudioAnalytics,
  StudioReviewDecision,
  StudioReviewItem,
  StudioAnnouncement,
  StudioAuditEntry,
  StudioCategory,
  StudioContentReport,
  StudioCourseDetail,
  StudioFinalDetail,
  StudioFinalSummary,
  StudioLearningPath,
  StudioLessonBlock,
  StudioLessonEditor,
  StudioMaterial,
  StudioMiniProject,
  StudioQuizDetail,
  StudioQuizQuestionInput,
  StudioStudent,
  StudioVersion,
} from './studioTypes';

/**
 * Admin Studio surface shared by the local authority and the Supabase provider.
 * Both implementations must return the same DTOs so screens stay provider-agnostic.
 */
export interface StudioAdminRepository {
  listManagedCourses(): Promise<Result<readonly CourseSummary[]>>;
  saveCourseDraft(draft: StudioCourseDraft): Promise<Result<CourseSummary>>;
  setCoursePublished(courseId: CourseId, published: boolean): Promise<Result<CourseSummary>>;
  submitCourseForReview?(courseId: CourseId): Promise<Result<void>>;
  listReviewQueue?(): Promise<Result<readonly StudioReviewItem[]>>;
  getCourseStats?(courseId: string): Promise<Result<{ readonly enrollments: number; readonly completedEnrollments: number; readonly avgProgressPercent: number; readonly quizAttempts: number; readonly lessonCount: number }>>;
  reviewCourse?(input: { readonly courseId: string; readonly decision: StudioReviewDecision; readonly note?: string | null; readonly expectedRevision?: number }): Promise<Result<void>>;

  getCourse(courseId: string): Promise<Result<StudioCourseDetail>>;
  updateCourse(input: {
    readonly courseId: string;
    readonly title: string;
    readonly subtitle: string;
    readonly description: string;
    readonly difficulty?: CourseDifficulty;
    readonly categoryId?: string | null;
    readonly outcomes?: readonly string[];
    readonly prerequisites?: readonly string[];
    readonly coverKey?: string | null;
  }): Promise<Result<CourseSummary>>;
  updateCoursePolicy(input: {
    readonly courseId: string;
    readonly requiresProjects: boolean;
    readonly minQuizPercent: number;
    readonly requiresFinal?: boolean;
  }): Promise<Result<void>>;

  addModule(courseId: string, name: string): Promise<Result<{ readonly id: string }>>;
  reorderModules(courseId: string, moduleIds: readonly string[]): Promise<Result<void>>;
  addLesson(moduleId: string, title: string): Promise<Result<{ readonly id: string }>>;
  reorderLessons(moduleId: string, lessonIds: readonly string[]): Promise<Result<void>>;
  updateLesson(input: {
    readonly lessonId: string; readonly title: string; readonly body: string;
    readonly youtubeUrl?: string | null; readonly expectedVersion?: number;
  }): Promise<Result<void>>;
  setLessonPreview(lessonId: string, preview: boolean): Promise<Result<void>>;
  addYoutube(lessonId: string, url: string): Promise<Result<void>>;

  getAnalytics(): Promise<Result<StudioAnalytics>>;
  listCategories(): Promise<Result<readonly StudioCategory[]>>;
  createCategory(input: { readonly name: string; readonly slug: string; readonly accent?: string }): Promise<Result<StudioCategory>>;
  updateCategory(input: {
    readonly categoryId: string;
    readonly name?: string;
    readonly description?: string;
    readonly accent?: string;
  }): Promise<Result<void>>;

  listStudents(): Promise<Result<readonly StudioStudent[]>>;
  createAnnouncement(input: {
    readonly title: string;
    readonly body: string;
    readonly audience?: 'all' | 'students' | 'admins';
    readonly published?: boolean;
  }): Promise<Result<StudioAnnouncement>>;
  listAnnouncements(): Promise<Result<readonly StudioAnnouncement[]>>;
  updateAnnouncement(id: string, input: { readonly published?: boolean }): Promise<Result<void>>;
  listAudit(): Promise<Result<readonly StudioAuditEntry[]>>;

  listVersions(courseId: string): Promise<Result<readonly StudioVersion[]>>;
  restoreVersion(courseId: string, versionId: string): Promise<Result<CourseSummary>>;

  addMaterial(input: {
    readonly lessonId: string;
    readonly title: string;
    readonly url: string;
    readonly description?: string;
  }): Promise<Result<StudioMaterial>>;
  deleteMaterial(lessonId: string, blockId: string): Promise<Result<void>>;
  getLessonEditor(lessonId: string): Promise<Result<StudioLessonEditor>>;
  saveLessonBlocks(lessonId: string, blocks: readonly StudioLessonBlock[], expectedVersion?: number): Promise<Result<{ readonly blocks: number }>>;

  listProjects(courseId?: string): Promise<Result<readonly StudioMiniProject[]>>;
  saveProject(input: {
    readonly projectId?: string;
    readonly courseId: string;
    readonly title: string;
    readonly slug: string;
    readonly description?: string;
    readonly level: 'beginner' | 'intermediate' | 'advanced';
    readonly estimatedMinutes: number;
    readonly goals?: readonly string[];
    readonly requirements?: readonly string[];
    readonly steps?: readonly { readonly title: string; readonly description: string }[];
    readonly starterCode?: string;
    readonly starterLanguage?: string;
    readonly hints?: readonly string[];
    readonly expectedOutput?: string;
    readonly solutionCode?: string;
    readonly solutionLanguage?: string;
    readonly checklist: readonly string[];
    readonly published: boolean;
  }): Promise<Result<{ readonly id: string }>>;
  setProjectPublished(projectId: string, published: boolean): Promise<Result<void>>;

  listReports(status?: string): Promise<Result<readonly StudioContentReport[]>>;
  updateReport(
    reportId: string,
    status: 'open' | 'reviewing' | 'resolved' | 'dismissed',
    resolutionNote?: string,
  ): Promise<Result<void>>;

  listPaths(): Promise<Result<readonly StudioLearningPath[]>>;
  savePath(input: {
    readonly pathId?: string;
    readonly title: string;
    readonly slug: string;
    readonly subtitle?: string;
    readonly description?: string;
    readonly level: 'beginner' | 'intermediate' | 'advanced';
    readonly published: boolean;
    readonly courseIds: readonly string[];
    readonly purpose?: string;
    readonly audience?: string;
    readonly prerequisites?: readonly string[];
    readonly skills?: readonly string[];
    readonly nextSteps?: string;
  }): Promise<Result<{ readonly id: string }>>;

  getQuizQuestions(lessonId: string): Promise<Result<StudioQuizDetail>>;
  saveQuizQuestions(input: {
    readonly lessonId: string;
    readonly title: string;
    readonly passPercent: number;
    readonly questions: readonly StudioQuizQuestionInput[];
  }): Promise<Result<{ readonly questionCount: number }>>;

  listCourseFinals(): Promise<Result<readonly StudioFinalSummary[]>>;
  getFinalEditor(finalId: string): Promise<Result<StudioFinalDetail>>;
  saveFinal(input: {
    readonly courseId: string;
    readonly title: string;
    readonly description: string | null;
    readonly passPercent: number;
    readonly timeLimitSeconds: number | null;
    readonly questions: readonly StudioQuizQuestionInput[];
  }): Promise<Result<{ readonly finalId: string; readonly questionCount: number }>>;
  setFinalPublished(finalId: string, published: boolean): Promise<Result<void>>;
}
