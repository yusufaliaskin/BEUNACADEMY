import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { PublicCatalogRepository } from '@/features/courses/data/publicCatalogRepository';
import type {
  LocalEnrollmentListItemDto,
  LocalLearningHttpPort,
} from '@/features/learning/data/localLearningHttpRepository';

export type LocalCurriculumCourseDto = LocalEnrollmentListItemDto['course'];
export type LocalCurriculumEnrollmentDto = LocalEnrollmentListItemDto['enrollment'];
export type LocalCurriculumProgressDto = LocalEnrollmentListItemDto['progress'];
export type LocalCurriculumLastLessonDto = LocalEnrollmentListItemDto['lastLesson'];

export interface LocalCurriculumLessonDto {
  readonly id: string;
  readonly moduleId: string;
  readonly title: string;
  readonly position: number;
  readonly completed: boolean;
  readonly completedPercent: number;
  readonly revision: number;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly updatedAt: string | null;
}

export interface LocalCurriculumModuleDto {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly position: number;
  readonly lessons: readonly LocalCurriculumLessonDto[];
}

/** Enrolled-course curriculum projection for the curriculum screen; composed from local authority reads. */
export interface LocalCurriculumDto {
  readonly course: LocalCurriculumCourseDto;
  readonly enrollment: LocalCurriculumEnrollmentDto;
  readonly modules: readonly LocalCurriculumModuleDto[];
  readonly progress: LocalCurriculumProgressDto;
  readonly completedLessonIds: readonly string[];
  readonly lastLesson: LocalCurriculumLastLessonDto;
}

export interface LocalCurriculumPort {
  getCurriculum(courseId: string): Promise<Result<LocalCurriculumDto>>;
}

export interface LocalCurriculumServiceOptions {
  readonly learning: Pick<LocalLearningHttpPort, 'listEnrollments' | 'getCourseProgress'>;
  readonly catalog: Pick<PublicCatalogRepository, 'getCourse'>;
}

const LOCAL_ID_PATTERN = /^[A-Za-z0-9_-]{1,150}$/;

function forbidden(): AppError {
  return new AppError({
    code: 'FORBIDDEN',
    messageKey: 'curriculum.enrollmentRequired',
    safeMessage: 'Müfredatı açmak için bu kursa kayıtlı olmanız gerekir.',
    retryable: false,
  });
}

function invalidResponse(): AppError {
  return new AppError({
    code: 'UNKNOWN',
    messageKey: 'curriculum.invalidResponse',
    safeMessage: 'Müfredat yanıtı okunamadı.',
  });
}

/**
 * Builds the module/lesson/progress view of an enrolled course strictly through the
 * local authority ports (enrollment list, course progress and local catalog detail).
 * Supabase is never consulted.
 */
export class LocalCurriculumService implements LocalCurriculumPort {
  private readonly learning: LocalCurriculumServiceOptions['learning'];
  private readonly catalog: LocalCurriculumServiceOptions['catalog'];

  constructor(options: LocalCurriculumServiceOptions) {
    this.learning = options.learning;
    this.catalog = options.catalog;
  }

  async getCurriculum(courseId: string): Promise<Result<LocalCurriculumDto>> {
    if (!LOCAL_ID_PATTERN.test(courseId)) {
      return err(new AppError({
        code: 'VALIDATION',
        messageKey: 'curriculum.courseInvalid',
        safeMessage: 'Eğitim bilgisi geçersiz.',
        retryable: false,
      }));
    }

    const enrollments = await this.learning.listEnrollments();
    if (!enrollments.ok) return enrollments;
    const item = enrollments.data.items.find((entry) => entry.enrollment.courseId === courseId);
    if (!item) return err(forbidden());

    const detail = await this.catalog.getCourse(item.course.slug);
    if (!detail.ok) return detail;
    if (detail.data.id !== courseId) return err(invalidResponse());

    const courseProgress = await this.learning.getCourseProgress(courseId);
    if (!courseProgress.ok) return courseProgress;

    const progressByLesson = new Map(courseProgress.data.items.map((entry) => [entry.lessonId, entry]));
    const modules: LocalCurriculumModuleDto[] = detail.data.modules.map((module) => ({
      id: module.id,
      title: module.title,
      description: module.description,
      position: module.position,
      lessons: module.lessons.map((lesson) => {
        const saved = progressByLesson.get(lesson.id);
        return {
          id: lesson.id,
          moduleId: lesson.moduleId,
          title: lesson.title,
          position: lesson.position,
          completed: saved?.completed ?? false,
          completedPercent: saved?.completedPercent ?? 0,
          revision: saved?.revision ?? 0,
          startedAt: saved?.startedAt ?? null,
          completedAt: saved?.completedAt ?? null,
          updatedAt: saved?.updatedAt ?? null,
        };
      }),
    }));

    const completedLessonIds = modules.flatMap((module) =>
      module.lessons.filter((lesson) => lesson.completed).map((lesson) => lesson.id));

    return ok({
      course: item.course,
      enrollment: item.enrollment,
      modules,
      progress: item.progress,
      completedLessonIds,
      lastLesson: item.lastLesson,
    });
  }
}