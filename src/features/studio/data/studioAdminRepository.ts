import type { Result } from '@/contracts/errors';
import type { CourseId, CourseSummary, StudioCourseDraft } from '@/contracts/models';
import type {
  LocalStudioAnalytics,
  LocalStudioAnnouncement,
  LocalStudioAuditEntry,
  LocalStudioCategory,
  LocalStudioContentReport,
  LocalStudioCourseDetail,
  LocalStudioFinalDetail,
  LocalStudioFinalSummary,
  LocalStudioLearningPath,
  LocalStudioLessonBlock,
  LocalStudioLessonEditor,
  LocalStudioMaterial,
  LocalStudioMiniProject,
  LocalStudioQuizDetail,
  LocalStudioQuizQuestionInput,
  LocalStudioStudent,
  LocalStudioVersion,
} from './localStudioHttpRepository';

/**
 * Admin Studio surface shared by the local authority and the Supabase provider.
 * Both implementations must return the same DTOs so screens stay provider-agnostic.
 */
export interface StudioAdminRepository {
  listManagedCourses(): Promise<Result<readonly CourseSummary[]>>;
  saveCourseDraft(draft: StudioCourseDraft): Promise<Result<CourseSummary>>;
  setCoursePublished(courseId: CourseId, published: boolean): Promise<Result<CourseSummary>>;

  getCourse(courseId: string): Promise<Result<LocalStudioCourseDetail>>;
  updateCourse(input: {
    readonly courseId: string;
    readonly title: string;
    readonly subtitle: string;
    readonly description: string;
  }): Promise<Result<CourseSummary>>;
  updateCoursePolicy(input: {
    readonly courseId: string;
    readonly requiresProjects: boolean;
    readonly minQuizPercent: number;
    readonly requiresFinal?: boolean;
  }): Promise<Result<void>>;

  addModule(courseId: string, name: string): Promise<Result<{ readonly id: string }>>;
  addLesson(moduleId: string, title: string): Promise<Result<{ readonly id: string }>>;
  updateLesson(input: { readonly lessonId: string; readonly title: string; readonly body: string }): Promise<Result<void>>;
  setLessonPreview(lessonId: string, preview: boolean): Promise<Result<void>>;
  addYoutube(lessonId: string, url: string): Promise<Result<void>>;

  getAnalytics(): Promise<Result<LocalStudioAnalytics>>;
  listCategories(): Promise<Result<readonly LocalStudioCategory[]>>;
  createCategory(input: { readonly name: string; readonly slug: string; readonly accent?: string }): Promise<Result<LocalStudioCategory>>;
  updateCategory(input: {
    readonly categoryId: string;
    readonly name?: string;
    readonly description?: string;
    readonly accent?: string;
  }): Promise<Result<void>>;

  listStudents(): Promise<Result<readonly LocalStudioStudent[]>>;
  createAnnouncement(input: { readonly title: string; readonly body: string }): Promise<Result<LocalStudioAnnouncement>>;
  listAnnouncements(): Promise<Result<readonly LocalStudioAnnouncement[]>>;
  listAudit(): Promise<Result<readonly LocalStudioAuditEntry[]>>;

  listVersions(courseId: string): Promise<Result<readonly LocalStudioVersion[]>>;
  restoreVersion(courseId: string, versionId: string): Promise<Result<CourseSummary>>;

  addMaterial(input: {
    readonly lessonId: string;
    readonly title: string;
    readonly url: string;
    readonly description?: string;
  }): Promise<Result<LocalStudioMaterial>>;
  deleteMaterial(lessonId: string, blockId: string): Promise<Result<void>>;
  getLessonEditor(lessonId: string): Promise<Result<LocalStudioLessonEditor>>;
  saveLessonBlocks(lessonId: string, blocks: readonly LocalStudioLessonBlock[]): Promise<Result<{ readonly blocks: number }>>;

  listProjects(courseId?: string): Promise<Result<readonly LocalStudioMiniProject[]>>;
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

  listReports(status?: string): Promise<Result<readonly LocalStudioContentReport[]>>;
  updateReport(
    reportId: string,
    status: 'open' | 'reviewing' | 'resolved' | 'dismissed',
    resolutionNote?: string,
  ): Promise<Result<void>>;

  listPaths(): Promise<Result<readonly LocalStudioLearningPath[]>>;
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

  getQuizQuestions(lessonId: string): Promise<Result<LocalStudioQuizDetail>>;
  saveQuizQuestions(input: {
    readonly lessonId: string;
    readonly title: string;
    readonly passPercent: number;
    readonly questions: readonly LocalStudioQuizQuestionInput[];
  }): Promise<Result<{ readonly questionCount: number }>>;

  listCourseFinals(): Promise<Result<readonly LocalStudioFinalSummary[]>>;
  getFinalEditor(finalId: string): Promise<Result<LocalStudioFinalDetail>>;
  saveFinal(input: {
    readonly courseId: string;
    readonly title: string;
    readonly description: string | null;
    readonly passPercent: number;
    readonly timeLimitSeconds: number | null;
    readonly questions: readonly LocalStudioQuizQuestionInput[];
  }): Promise<Result<{ readonly finalId: string; readonly questionCount: number }>>;
  setFinalPublished(finalId: string, published: boolean): Promise<Result<void>>;
}
