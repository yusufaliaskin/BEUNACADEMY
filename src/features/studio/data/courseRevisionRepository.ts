import { z } from 'zod';
import { AppError } from '@/contracts/errors';
import type { AccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';

const row = z.looseObject({ id: z.string() });
const snapshotCourseSchema = z.looseObject({
  id: z.string(),
  title: z.string(),
  subtitle: z.string().nullish(),
  description: z.string().nullish(),
  cover_key: z.string().nullish(),
  category_id: z.string().nullish(),
  difficulty: z.string().nullish(),
  language: z.string().nullish(),
  estimated_minutes: z.number().nullish(),
  outcomes_json: z.array(z.string()).nullish(),
  prerequisites_json: z.array(z.string()).nullish(),
  skills_json: z.array(z.string()).nullish(),
  target_audience: z.string().nullish(),
  instructor_name: z.string().nullish(),
  instructor_title: z.string().nullish(),
});
const moduleSchema = row.extend({ name: z.string(), description: z.string().nullish(), position: z.number().default(0) });
const lessonSchema = row.extend({
  module_id: z.string().default(''), title: z.string().default(''), type: z.string().default('reading'),
  position: z.number().default(0), estimated_minutes: z.number().nullish(), objective: z.string().nullish(),
  blocks_version: z.number().nullish(), completion_rule: z.string().nullish(),
  preview: z.boolean().nullish(), xp_reward: z.number().nullish(),
});
const blockSchema = row.extend({
  lesson_id: z.string().default(''), type: z.string().default('markdown'), position: z.number().default(0),
  payload_json: z.record(z.string(), z.unknown()).default({}),
});
const assetSchema = row.extend({
  lesson_id: z.string().default(''), kind: z.string().default('video'), uri: z.string().default(''),
  bytes: z.number().nullish(), checksum: z.string().nullish(), version: z.number().nullish(),
});
const quizSchema = row.extend({
  lesson_id: z.string().nullish(), course_id: z.string().default(''), title: z.string().default(''),
  description: z.string().nullish(), quiz_version: z.number().default(1), question_count: z.number().default(0),
  time_limit_seconds: z.number().nullish(), pass_percent: z.number().int().min(0).max(100).default(70),
  xp_reward: z.number().default(25), position: z.number().default(0),
});
const questionSchema = row.extend({
  quiz_id: z.string().default(''), type: z.string().default('single'), prompt: z.string().default(''),
  payload_json: z.record(z.string(), z.unknown()).default({}), explanation: z.string().nullish(),
  points: z.number().default(10), position: z.number().default(0),
});
const optionSchema = row.extend({
  question_id: z.string().default(''), label: z.string().default(''), is_correct: z.boolean().default(false),
  match_key: z.string().nullish(), position: z.number().default(0),
});
const finalSchema = row.extend({
  course_id: z.string().default(''), title: z.string().default(''), description: z.string().nullish(),
  version: z.number().default(1), pass_percent: z.number().int().min(0).max(100).default(70), time_limit_seconds: z.number().nullish(),
  published: z.boolean().default(true),
});
const finalQuestionSchema = questionSchema.omit({ quiz_id: true }).extend({ final_id: z.string().default('') });
const projectSchema = row.extend({
  course_id: z.string().default(''), slug: z.string().default(''), title: z.string().default(''),
  description: z.string().default(''), level: z.string().default('beginner'), estimated_minutes: z.number().default(30),
  goals_json: z.array(z.string()).default([]), requirements_json: z.array(z.string()).default([]),
  steps_json: z.array(z.unknown()).default([]), starter_code: z.string().default(''),
  starter_language: z.string().default('python'), hints_json: z.array(z.string()).default([]),
  expected_output: z.string().default(''), solution_code: z.string().default(''),
  solution_language: z.string().default('python'), checklist_json: z.array(z.string()).default([]),
  published: z.boolean().default(true),
});
const snapshotSchema = z.looseObject({
  course: snapshotCourseSchema,
  modules: z.array(moduleSchema).default([]),
  lessons: z.array(lessonSchema).default([]),
  blocks: z.array(blockSchema).default([]),
  assets: z.array(assetSchema).default([]),
  quizzes: z.array(quizSchema).default([]),
  questions: z.array(questionSchema).default([]),
  options: z.array(optionSchema).default([]),
  finals: z.array(finalSchema).default([]),
  finalQuestions: z.array(finalQuestionSchema).default([]),
  finalOptions: z.array(optionSchema).default([]),
  projects: z.array(projectSchema).default([]),
});
const revisionStatus = z.enum(['draft', 'submitted', 'changes_requested', 'approved', 'published', 'rejected', 'restored']);
const summarySchema = z.object({
  courseId: z.string(),
  revision: z.number().int(),
  status: revisionStatus,
  updatedAt: z.string(),
  reviewNote: z.string().nullish(),
  title: z.string().nullish(),
  createdBy: z.string().nullish(),
});
const draftSchema = summarySchema.extend({ snapshot: snapshotSchema, live: snapshotSchema.nullish() });

export type CourseRevisionSnapshot = z.infer<typeof snapshotSchema>;
export type RevisionCourse = CourseRevisionSnapshot['course'];
export type RevisionModule = CourseRevisionSnapshot['modules'][number];
export type RevisionLesson = CourseRevisionSnapshot['lessons'][number];
export type RevisionBlock = CourseRevisionSnapshot['blocks'][number];
export type RevisionQuiz = CourseRevisionSnapshot['quizzes'][number];
export type RevisionQuestion = CourseRevisionSnapshot['questions'][number];
export type RevisionOption = CourseRevisionSnapshot['options'][number];
export type RevisionFinal = CourseRevisionSnapshot['finals'][number];
export type RevisionFinalQuestion = CourseRevisionSnapshot['finalQuestions'][number];
export type RevisionProject = CourseRevisionSnapshot['projects'][number];
export type CourseRevision = z.infer<typeof draftSchema>;
export type CourseRevisionDecision = 'approve' | 'request_changes' | 'reject';

interface RevisionRpc {
  rpc(name: string, args: Record<string, unknown>): {
    abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
  };
}

function revisionServerError(error: { code?: string; message?: string }): AppError | null {
  if (error.code !== '22023' || typeof error.message !== 'string') return null;
  if (error.message.includes('revision_removes_learner_data')) {
    return new AppError({ code: 'VALIDATION', messageKey: 'revision.learnerData',
      safeMessage: 'Öğrenci ilerlemesi veya sınav geçmişi olan ders, quiz ya da proje kaldırılamaz. Bu içerikleri koruyarak devam edin.' });
  }
  if (error.message.startsWith('PUBLISH_VALIDATION:')) {
    return new AppError({ code: 'VALIDATION', messageKey: 'revision.publishValidation',
      safeMessage: error.message.slice('PUBLISH_VALIDATION:'.length).trim() });
  }
  return null;
}

export class CourseRevisionRepository {
  constructor(private readonly accountId: string, private readonly scope: AccountScopeManager) {}

  private async request<T>(name: string, args: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
    const scope = this.scope;
    const { epoch, signal } = scope.captureRequestContext();
    const requireAccount = () => {
      if (scope.isStale(epoch, signal) || scope.getAccountId() !== this.accountId) {
        throw new AppError({ code: 'AUTH_REQUIRED', messageKey: 'revision.accountChanged',
          safeMessage: 'Hesap değişti. Ekranı yeniden açın.' });
      }
    };
    requireAccount();
    const client = getSupabaseClient();
    if (!client.ok) throw client.error;
    const { data, error } = await (client.data as unknown as RevisionRpc).rpc(name, args).abortSignal(signal);
    requireAccount();
    if (error?.code === 'PGRST202') {
      throw new AppError({ code: 'PENDING', messageKey: 'revision.serverPending',
        safeMessage: 'Revizyon işlemleri sunucuda henüz etkin değil.' });
    }
    if (error?.code === '40001' || error?.code === '55P03') {
      throw new AppError({ code: 'CONFLICT', messageKey: 'revision.conflict',
        safeMessage: 'Revizyon değişti. Ekranı yeniden açıp güncel sürümü yükleyin.' });
    }
    const serverError = error ? revisionServerError(error) : null;
    if (serverError) throw serverError;
    if (error) throw mapSupabaseError(error);
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      throw new AppError({ code: 'UNKNOWN', messageKey: 'revision.invalidResponse',
        safeMessage: 'Revizyon verileri yüklenemedi.' });
    }
    return parsed.data;
  }

  openDraft(courseId: string) {
    return this.request('api_get_or_create_course_revision_draft', { p_course_id: courseId }, draftSchema);
  }

  get(courseId: string, revision: number) {
    return this.request('api_get_course_revision', {
      p_course_id: courseId, p_revision: revision,
    }, draftSchema);
  }

  listReviews() {
    return this.request('api_list_course_revision_reviews', {}, z.array(summarySchema));
  }

  save(draft: CourseRevision, snapshot: CourseRevisionSnapshot) {
    return this.request('api_save_course_revision_draft', {
      ...this.revisionArgs(draft), p_snapshot: snapshot,
    }, draftSchema);
  }

  submit(draft: CourseRevision) {
    return this.request('api_submit_course_revision_draft', this.revisionArgs(draft), draftSchema);
  }

  review(draft: CourseRevision, decision: CourseRevisionDecision, note: string) {
    return this.request('api_review_course_revision', {
      ...this.revisionArgs(draft), p_decision: decision, p_note: note.trim() || null,
    }, draftSchema);
  }

  publish(draft: CourseRevision) {
    return this.request('api_publish_course_revision', this.revisionArgs(draft), draftSchema);
  }

  private revisionArgs(draft: CourseRevision) {
    return { p_course_id: draft.courseId, p_revision: draft.revision, p_expected_updated_at: draft.updatedAt };
  }
}
