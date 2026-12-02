import { z } from 'zod';
import { QUESTION_TYPES, type QuestionType } from '../src/contracts/models';

export const EXPECTED_COURSES = [
  {
    key: 'python',
    courseId: 'course-beun-python-101',
    slug: 'python-temelleri',
    categoryId: 'cat-python',
    categorySlug: 'python-programlama',
    title: 'Python Programlamaya Giriş',
  },
  {
    key: 'web',
    courseId: 'course-beun-web-101',
    slug: 'web-gelistirme',
    categoryId: 'cat-web',
    categorySlug: 'web-gelistirme',
    title: 'Web Geliştirmeye Giriş',
  },
  {
    key: 'sql',
    courseId: 'course-beun-sql-101',
    slug: 'sql-veritabani',
    categoryId: 'cat-data',
    categorySlug: 'veri-bilimi',
    title: 'SQL ve Veritabanı Temelleri',
  },
  {
    key: 'sec',
    courseId: 'course-beun-sec-101',
    slug: 'siber-guvenlik',
    categoryId: 'cat-security',
    categorySlug: 'siber-guvenlik',
    title: 'Siber Güvenlik ve Dijital Güvenlik',
  },
  {
    key: 'ai',
    courseId: 'course-beun-ai-101',
    slug: 'yapay-zeka-temelleri',
    categoryId: 'cat-ai',
    categorySlug: 'yapay-zeka',
    title: 'Yapay Zekâya Giriş',
  },
] as const;

export const MIN_QUESTION_TYPE_COUNTS: Record<QuestionType, number> = {
  single: 15,
  multiple: 8,
  boolean: 10,
  fill: 8,
  ordering: 6,
  matching: 6,
  image: 5,
};

export const FORBIDDEN_PAYLOAD_KEYS = [
  'isCorrect',
  'is_correct',
  'matchKey',
  'match_key',
  'correctExplanation',
  'distractorRationales',
  'compiledExplanation',
  'acceptedAnswers',
  'correctOptionId',
  'correctOptionIds',
  'targetRegionId',
  'answer',
] as const;

const FORBIDDEN_TEXT_PATTERNS: readonly RegExp[] = [
  /\blorem\s+ipsum\b/i,
  /\bprof\.\s*dr\./i,
  /\bdoç\.\s*dr\./i,
  /\bdr\.\s+[A-ZÇĞİÖŞÜ][a-zçğıöşü]+/,
  /\barş\.\s*gör\./i,
  /\byrd\.\s*doç\./i,
];

/* -------------------------------------------------------------------------- */
/* Lesson Blocks                                                              */
/* -------------------------------------------------------------------------- */

const HeadingPayloadSchema = z.object({
  level: z.number().int().min(1).max(4),
  text: z.string().min(3),
}).strict();

const TextPayloadSchema = z.object({
  text: z.string().min(10),
}).strict();

const CalloutPayloadSchema = z.object({
  title: z.string().min(2).nullable(),
  text: z.string().min(10),
}).strict();

const BulletsPayloadSchema = z.object({
  points: z.array(z.string().min(3)).min(2),
}).strict();

const StepsPayloadSchema = z.object({
  steps: z.array(
    z.object({
      title: z.string().min(2),
      description: z.string().min(5),
    }).strict(),
  ).min(2),
}).strict();

const FlashcardsPayloadSchema = z.object({
  cards: z.array(
    z.object({
      id: z.string().min(1).optional(),
      front: z.string().min(2),
      back: z.string().min(2),
    }).strict(),
  ).min(2),
}).strict();

const CodePayloadSchema = z.object({
  language: z.string().min(1),
  code: z.string().min(5),
  filename: z.string().min(1).nullable(),
}).strict();

const ImageBlockPayloadSchema = z.object({
  src: z.string().min(3),
  alt: z.string().min(5),
  caption: z.string().nullable(),
}).strict();

/**
 * Public YouTube reference. `videoId` is the canonical 11-character ID; `title`
 * is the verified public title returned by the YouTube oEmbed endpoint.
 */
const YoutubeBlockPayloadSchema = z.object({
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  title: z.string().min(3),
}).strict();

const PracticePayloadSchema = z.object({
  objective: z.string().min(10),
  requirements: z.array(z.string().min(5)).min(2),
  deliverables: z.array(z.string().min(5)).min(1),
}).strict();

const WarningPayloadSchema = z.object({
  title: z.string().min(2).nullable(),
  text: z.string().min(10),
}).strict();

const ExpandablePayloadSchema = z.object({
  title: z.string().min(3),
  text: z.string().min(10),
}).strict();

const TermPayloadSchema = z.object({
  term: z.string().min(2),
  definition: z.string().min(10),
}).strict();

const KnowledgeCheckPayloadSchema = z.object({
  question: z.string().min(10),
  options: z.array(
    z.object({ label: z.string().min(1), correct: z.boolean() }).strict(),
  ).min(2).max(6),
  explanation: z.string().min(10).nullable(),
}).strict().superRefine((value, ctx) => {
  if (!value.options.some((option) => option.correct)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'knowledge_check needs at least one correct option' });
  }
});

const PredictPayloadSchema = z.object({
  code: z.string().min(5),
  language: z.string().min(1),
  expectedOutput: z.string().min(1),
  explanation: z.string().min(10).nullable(),
}).strict();

const TablePayloadSchema = z.object({
  headers: z.array(z.string().min(1)).min(2),
  rows: z.array(z.array(z.string().min(1))).min(1),
  caption: z.string().min(3).nullable(),
}).strict().superRefine((value, ctx) => {
  value.rows.forEach((row, index) => {
    if (row.length !== value.headers.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `table row ${index + 1} must match header count` });
    }
  });
});

const SummaryPayloadSchema = z.object({
  points: z.array(z.string().min(5)).min(2),
}).strict();

const HttpsUrlSchema = z.string().refine((value) => /^https:\/\/[^\s]+$/i.test(value), 'URL must use https');

const ReferencesPayloadSchema = z.object({
  items: z.array(
    z.object({ title: z.string().min(3), url: HttpsUrlSchema }).strict(),
  ).min(1).max(12),
}).strict();

const ComparisonPayloadSchema = z.object({
  leftTitle: z.string().min(2),
  rightTitle: z.string().min(2),
  rows: z.array(
    z.object({ label: z.string(), left: z.string().min(1), right: z.string().min(1) }).strict(),
  ).min(1).max(20),
}).strict();

export const LessonBlockManifestSchema = z.discriminatedUnion('type', [
  z.object({ id: z.string(), type: z.literal('heading'), position: z.number().int().min(1), payload: HeadingPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('paragraph'), position: z.number().int().min(1), payload: TextPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('markdown'), position: z.number().int().min(1), payload: TextPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('callout'), position: z.number().int().min(1), payload: CalloutPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('bullets'), position: z.number().int().min(1), payload: BulletsPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('steps'), position: z.number().int().min(1), payload: StepsPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('flashcards'), position: z.number().int().min(1), payload: FlashcardsPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('code'), position: z.number().int().min(1), payload: CodePayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('image'), position: z.number().int().min(1), payload: ImageBlockPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('youtube'), position: z.number().int().min(1), payload: YoutubeBlockPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('practice'), position: z.number().int().min(1), payload: PracticePayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('warning'), position: z.number().int().min(1), payload: WarningPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('expandable'), position: z.number().int().min(1), payload: ExpandablePayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('term'), position: z.number().int().min(1), payload: TermPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('knowledge_check'), position: z.number().int().min(1), payload: KnowledgeCheckPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('predict'), position: z.number().int().min(1), payload: PredictPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('table'), position: z.number().int().min(1), payload: TablePayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('summary'), position: z.number().int().min(1), payload: SummaryPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('references'), position: z.number().int().min(1), payload: ReferencesPayloadSchema }).strict(),
  z.object({ id: z.string(), type: z.literal('comparison'), position: z.number().int().min(1), payload: ComparisonPayloadSchema }).strict(),
]);

export type LessonBlockManifest = z.infer<typeof LessonBlockManifestSchema>;

/* -------------------------------------------------------------------------- */
/* Quiz, Questions & Options                                                  */
/* -------------------------------------------------------------------------- */

const ImageRegionSchema = z.object({
  regionId: z.string().min(2),
  label: z.string().min(2),
  shape: z.enum(['rect', 'circle']),
  xNorm: z.number().min(0).max(1),
  yNorm: z.number().min(0).max(1),
  widthNorm: z.number().gt(0).max(1),
  heightNorm: z.number().gt(0).max(1),
}).strict();

const OptionManifestSchema = z.object({
  id: z.string().min(3),
  label: z.string().min(1),
  isCorrect: z.boolean(),
  matchKey: z.string().nullable(),
  position: z.number().int().min(1),
}).strict();

export const QuestionManifestSchema = z.object({
  id: z.string().min(3),
  type: z.enum(QUESTION_TYPES),
  prompt: z.string().min(10),
  payload: z.record(z.string(), z.unknown()),
  points: z.number().int().min(5).max(50),
  position: z.number().int().min(1),
  correctExplanation: z.string().min(15),
  distractorRationales: z.record(z.string(), z.string().min(8)),
  options: z.array(OptionManifestSchema).min(1),
}).strict();

export type QuestionManifest = z.infer<typeof QuestionManifestSchema>;

const QuizManifestSchema = z.object({
  id: z.string().min(3),
  title: z.string().min(5),
  description: z.string().min(10),
  quizVersion: z.literal(1),
  timeLimitSeconds: z.number().int().positive().nullable(),
  passPercent: z.literal(70),
  xpReward: z.number().int().min(20).max(50),
  position: z.number().int().min(1),
  questions: z.array(QuestionManifestSchema).min(4).max(6),
}).strict();

export type QuizManifest = z.infer<typeof QuizManifestSchema>;

/* -------------------------------------------------------------------------- */
/* Lessons, Modules, Course & Category                                        */
/* -------------------------------------------------------------------------- */

const LessonAssetManifestSchema = z.object({
  id: z.string().uuid(),
  kind: z.string().min(2),
  uri: z.string().min(5),
  bytes: z.number().int().nonnegative().nullable(),
  checksum: z.string().min(4).nullable(),
  version: z.number().int().min(1),
}).strict();

const LessonManifestSchema = z.object({
  id: z.string().min(5),
  title: z.string().min(5),
  type: z.enum(['reading', 'practice']),
  estimatedMinutes: z.number().int().min(3).max(6),
  objective: z.string().min(15),
  completionRule: z.enum(['view', 'quiz_pass']),
  preview: z.boolean(),
  position: z.number().int().min(1).max(2),
  xpReward: z.number().int().min(10).max(40),
  blocks: z.array(LessonBlockManifestSchema).min(5),
  assets: z.array(LessonAssetManifestSchema),
  quiz: QuizManifestSchema.optional(),
}).strict();

const ModuleManifestSchema = z.object({
  id: z.string().min(5),
  name: z.string().min(5),
  description: z.string().min(10),
  position: z.number().int().min(1).max(3),
  lessons: z.array(LessonManifestSchema).length(2),
}).strict();

export const CourseManifestSchema = z.object({
  schemaVersion: z.literal(1),
  category: z.object({
    id: z.string().min(3),
    slug: z.string().min(3),
    name: z.string().min(3),
    description: z.string().min(10),
    accent: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    artworkKey: z.string().min(3),
    position: z.number().int().min(1).max(5),
  }).strict(),
  course: z.object({
    id: z.string().min(5),
    slug: z.string().min(5),
    title: z.string().min(5),
    subtitle: z.string().min(10),
    description: z.string().min(30),
    coverKey: z.string().nullable(),
    difficulty: z.literal('beginner'),
    language: z.literal('tr'),
    outcomes: z.array(z.string().min(10)).min(3),
    prerequisites: z.array(z.string().min(3)),
    skills: z.array(z.string().min(2)).min(3),
    targetAudience: z.string().min(10),
    instructorName: z.literal('Beün Academy İçerik Ekibi'),
    instructorTitle: z.null(),
    published: z.literal(true),
    contentVersion: z.literal(1),
  }).strict(),
  modules: z.array(ModuleManifestSchema).length(3),
}).strict();

export type CourseManifest = z.infer<typeof CourseManifestSchema>;

/* -------------------------------------------------------------------------- */
/* Helpers: Explanation Compiler & Deep Leakage / Content Validators          */
/* -------------------------------------------------------------------------- */

export function compileQuestionExplanation(q: QuestionManifest): string {
  const parts: string[] = [`Doğru yanıt: ${q.correctExplanation.trim()}`];
  const entries = Object.entries(q.distractorRationales);
  if (entries.length > 0) {
    const optionLabelMap = new Map(q.options.map((o) => [o.id, o.label]));
    const distractorLines = entries.map(([key, rationale]) => {
      const label = optionLabelMap.get(key) ?? key;
      return `• ${label}: ${rationale.trim()}`;
    });
    parts.push(`Diğer seçenekler / yaygın hatalar:\n${distractorLines.join('\n')}`);
  }
  return parts.join('\n\n');
}

function assertNoForbiddenKeys(obj: unknown, pathLabel: string, errors: string[]): void {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => assertNoForbiddenKeys(item, `${pathLabel}[${idx}]`, errors));
    return;
  }
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    if ((FORBIDDEN_PAYLOAD_KEYS as readonly string[]).includes(key)) {
      errors.push(`[LEAK] Forbidden key "${key}" found in ${pathLabel}`);
    }
    assertNoForbiddenKeys(value, `${pathLabel}.${key}`, errors);
  }
}

function scanForbiddenText(value: unknown, pathLabel: string, errors: string[]): void {
  if (typeof value === 'string') {
    for (const pattern of FORBIDDEN_TEXT_PATTERNS) {
      if (pattern.test(value)) {
        errors.push(`[CONTENT] Forbidden pattern ${pattern} matched in ${pathLabel}: "${value.slice(0, 80)}"`);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => scanForbiddenText(item, `${pathLabel}[${idx}]`, errors));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      scanForbiddenText(v, `${pathLabel}.${k}`, errors);
    }
  }
}

export interface CatalogValidationReport {
  valid: boolean;
  errors: string[];
  stats: {
    courses: number;
    modules: number;
    lessons: number;
    blocks: number;
    quizzes: number;
    questions: number;
    answerOptions: number;
    questionTypeCounts: Record<QuestionType, number>;
    imageQuestionsByCourse: Record<string, number>;
    codeBlockCount: number;
    youtubeBlockCount: number;
  };
}

export function validateCatalogManifests(manifests: CourseManifest[]): CatalogValidationReport {
  const errors: string[] = [];
  const questionTypeCounts: Record<QuestionType, number> = {
    single: 0,
    multiple: 0,
    boolean: 0,
    fill: 0,
    ordering: 0,
    matching: 0,
    image: 0,
  };
  const imageQuestionsByCourse: Record<string, number> = {};
  const youtubeBlocksByCourse: Record<string, number> = {};

  let moduleCount = 0;
  let lessonCount = 0;
  let blockCount = 0;
  let quizCount = 0;
  let questionCount = 0;
  let optionCount = 0;
  let codeBlockCount = 0;
  let youtubeBlockCount = 0;

  const seenIds = new Set<string>();
  const registerId = (kind: string, id: string) => {
    if (seenIds.has(id)) {
      errors.push(`[DUP_ID] Duplicate ${kind} ID: ${id}`);
    }
    seenIds.add(id);
  };

  if (manifests.length !== EXPECTED_COURSES.length) {
    errors.push(`Expected ${EXPECTED_COURSES.length} courses, found ${manifests.length}`);
  }

  const expectedBySlug = new Map(EXPECTED_COURSES.map((c) => [c.slug, c]));
  const seenSlugs = new Set<string>();

  for (const manifest of manifests) {
    const parsed = CourseManifestSchema.safeParse(manifest);
    if (!parsed.success) {
      errors.push(`[SCHEMA] ${manifest.course?.slug ?? 'unknown'}: ${parsed.error.message}`);
      continue;
    }

    const data = parsed.data;
    const expected = expectedBySlug.get(data.course.slug as (typeof EXPECTED_COURSES)[number]['slug']);
    if (!expected) {
      errors.push(`[SLUG] Unexpected course slug: ${data.course.slug}`);
      continue;
    }
    seenSlugs.add(data.course.slug);
    imageQuestionsByCourse[data.course.id] = 0;
    youtubeBlocksByCourse[data.course.id] = 0;

    if (data.course.id !== expected.courseId) {
      errors.push(`[ID] Course ${data.course.slug} must have id ${expected.courseId}, got ${data.course.id}`);
    }
    if (data.course.title !== expected.title) {
      errors.push(`[TITLE] Course ${data.course.slug} must have title "${expected.title}", got "${data.course.title}"`);
    }
    if (data.category.id !== expected.categoryId || data.category.slug !== expected.categorySlug) {
      errors.push(`[CAT] Course ${data.course.slug} category mismatch: expected ${expected.categoryId}/${expected.categorySlug}`);
    }

    registerId('category', data.category.id);
    registerId('course', data.course.id);
    scanForbiddenText(data, data.course.slug, errors);

    const key = expected.key;

    data.modules.forEach((mod, mIdx) => {
      moduleCount += 1;
      const mNum = mIdx + 1;
      const expectedModId = `mod-beun-${key}-${mNum}`;
      if (mod.id !== expectedModId || mod.position !== mNum) {
        errors.push(`[MOD_ID] Expected ${expectedModId} (pos ${mNum}), got ${mod.id} (pos ${mod.position})`);
      }
      registerId('module', mod.id);

      mod.lessons.forEach((lesson, lIdx) => {
        lessonCount += 1;
        const lNum = lIdx + 1;
        const expectedLessonId = `lesson-beun-${key}-m${mNum}-l${lNum}`;
        if (lesson.id !== expectedLessonId || lesson.position !== lNum) {
          errors.push(`[LESSON_ID] Expected ${expectedLessonId} (pos ${lNum}), got ${lesson.id} (pos ${lesson.position})`);
        }
        registerId('lesson', lesson.id);

        if (lNum === 1) {
          if (lesson.type !== 'reading' || lesson.completionRule !== 'view') {
            errors.push(`[LESSON_RULE] ${lesson.id} must be reading/view`);
          }
          if (lesson.preview !== (mNum === 1)) {
            errors.push(`[LESSON_PREVIEW] ${lesson.id} preview must be ${mNum === 1}`);
          }
          if (lesson.xpReward !== 15) {
            errors.push(`[LESSON_XP] ${lesson.id} xpReward must be 15`);
          }
          if (lesson.quiz) {
            errors.push(`[LESSON_QUIZ] ${lesson.id} (L1) must not carry a quiz`);
          }
        } else {
          if (lesson.type !== 'practice' || lesson.completionRule !== 'quiz_pass') {
            errors.push(`[LESSON_RULE] ${lesson.id} must be practice/quiz_pass`);
          }
          if (lesson.preview !== false) {
            errors.push(`[LESSON_PREVIEW] ${lesson.id} preview must be false`);
          }
          if (lesson.xpReward !== 20) {
            errors.push(`[LESSON_XP] ${lesson.id} xpReward must be 20`);
          }
          if (!lesson.quiz) {
            errors.push(`[LESSON_QUIZ] ${lesson.id} (L2) must carry a module-end mini quiz`);
          }
        }

        // Validate blocks
        let hasHeading1 = false;
        let hasSummary = false;
        let hasResources = false;
        let hasPractice = false;
        let hasTerm = false;
        let hasTable = false;
        let hasKnowledgeCheck = false;
        let hasMistakeWarning = false;
        let hasSummaryBlock = false;
        let hasReferencesBlock = false;

        lesson.blocks.forEach((blk, bIdx) => {
          blockCount += 1;
          const bPos = bIdx + 1;
          const expectedBlkId = `blk-beun-${key}-m${mNum}-l${lNum}-${bPos}`;
          if (blk.id !== expectedBlkId || blk.position !== bPos) {
            errors.push(`[BLK_ID] Expected ${expectedBlkId} (pos ${bPos}), got ${blk.id} (pos ${blk.position})`);
          }
          registerId('block', blk.id);

          if (blk.type === 'heading' && blk.payload.level === 1) hasHeading1 = true;
          if (blk.type === 'code') codeBlockCount += 1;
          if (blk.type === 'youtube') {
            youtubeBlockCount += 1;
            youtubeBlocksByCourse[data.course.id] = (youtubeBlocksByCourse[data.course.id] ?? 0) + 1;
          }
          if (blk.type === 'practice') hasPractice = true;
          if (blk.type === 'term') hasTerm = true;
          if (blk.type === 'table') hasTable = true;
          if (blk.type === 'knowledge_check') hasKnowledgeCheck = true;
          if (blk.type === 'warning') hasMistakeWarning = true;
          if (blk.type === 'summary') hasSummaryBlock = true;
          if (blk.type === 'references') hasReferencesBlock = true;
          if (blk.type === 'callout' && blk.payload.title === 'Özet') hasSummary = true;
          if (blk.type === 'callout' && blk.payload.title === 'Kaynaklar') {
            hasResources = true;
            if (!/https:\/\//.test(blk.payload.text)) {
              errors.push(`[RESOURCES] ${lesson.id} Kaynaklar callout must include official HTTPS URL(s)`);
            }
          }
        });

        if (!hasHeading1) errors.push(`[BLOCK] ${lesson.id} missing level-1 heading block`);
        if (!hasSummary) errors.push(`[BLOCK] ${lesson.id} missing "Özet" callout block`);
        if (!hasResources) errors.push(`[BLOCK] ${lesson.id} missing "Kaynaklar" callout block`);
        if (lNum === 2 && !hasPractice) errors.push(`[BLOCK] ${lesson.id} (L2) missing practice block`);
        if (!hasTerm) errors.push(`[DEPTH] ${lesson.id} missing technical term block`);
        if (!hasTable) errors.push(`[DEPTH] ${lesson.id} missing table block`);
        if (!hasKnowledgeCheck) errors.push(`[DEPTH] ${lesson.id} missing in-lesson knowledge_check block`);
        if (!hasMistakeWarning) errors.push(`[DEPTH] ${lesson.id} missing common-mistake warning block`);
        if (!hasSummaryBlock) errors.push(`[DEPTH] ${lesson.id} missing summary block`);
        if (!hasReferencesBlock) errors.push(`[DEPTH] ${lesson.id} missing references block`);

        // Validate Quiz
        if (lesson.quiz) {
          const quiz = lesson.quiz;
          quizCount += 1;
          const expectedQuizId = `quiz-beun-${key}-m${mNum}`;
          const expectedXp = mNum === 3 ? 35 : 25;
          if (quiz.id !== expectedQuizId) {
            errors.push(`[QUIZ_ID] Expected ${expectedQuizId}, got ${quiz.id}`);
          }
          if (quiz.xpReward !== expectedXp) {
            errors.push(`[QUIZ_XP] ${quiz.id} expected xpReward=${expectedXp}, got ${quiz.xpReward}`);
          }
          registerId('quiz', quiz.id);

          quiz.questions.forEach((q, qIdx) => {
            questionCount += 1;
            const qPos = qIdx + 1;
            const expectedQId = `q-beun-${key}-m${mNum}-${qPos}`;
            if (q.id !== expectedQId || q.position !== qPos) {
              errors.push(`[Q_ID] Expected ${expectedQId} (pos ${qPos}), got ${q.id} (pos ${q.position})`);
            }
            registerId('question', q.id);
            assertNoForbiddenKeys(q.payload, `${q.id}.payload`, errors);

            questionTypeCounts[q.type] += 1;
            if (q.type === 'image') {
              imageQuestionsByCourse[data.course.id] = (imageQuestionsByCourse[data.course.id] ?? 0) + 1;
            }

            q.options.forEach((ao, oIdx) => {
              optionCount += 1;
              const oPos = oIdx + 1;
              const expectedAoId = `ao-beun-${key}-m${mNum}-q${qPos}-${oPos}`;
              if (ao.id !== expectedAoId || ao.position !== oPos) {
                errors.push(`[AO_ID] Expected ${expectedAoId} (pos ${oPos}), got ${ao.id} (pos ${ao.position})`);
              }
              registerId('answer_option', ao.id);
            });

            // Type-specific structural & grading checks
            const correctOpts = q.options.filter((o) => o.isCorrect);
            const wrongOpts = q.options.filter((o) => !o.isCorrect);

            if (q.type === 'single') {
              if (q.options.length < 3 || q.options.length > 4) {
                errors.push(`[Q_SINGLE] ${q.id} must have 3-4 options`);
              }
              if (correctOpts.length !== 1) {
                errors.push(`[Q_SINGLE] ${q.id} must have exactly 1 correct option`);
              }
              for (const wo of wrongOpts) {
                if (!q.distractorRationales[wo.id]) {
                  errors.push(`[Q_RATIONALE] ${q.id} missing distractor rationale for ${wo.id}`);
                }
              }
            } else if (q.type === 'multiple') {
              if (q.options.length !== 4 || correctOpts.length < 2) {
                errors.push(`[Q_MULTIPLE] ${q.id} must have 4 options and >=2 correct`);
              }
              const minSel = q.payload.minSelections;
              const maxSel = q.payload.maxSelections;
              if (typeof minSel !== 'number' || typeof maxSel !== 'number' || minSel < 1 || maxSel < correctOpts.length) {
                errors.push(`[Q_MULTIPLE] ${q.id} payload must define valid minSelections/maxSelections`);
              }
              for (const wo of wrongOpts) {
                if (!q.distractorRationales[wo.id]) {
                  errors.push(`[Q_RATIONALE] ${q.id} missing distractor rationale for ${wo.id}`);
                }
              }
            } else if (q.type === 'boolean') {
              if (q.options.length !== 2 || correctOpts.length !== 1) {
                errors.push(`[Q_BOOLEAN] ${q.id} must have 2 options (Doğru/Yanlış) and 1 correct`);
              }
              const labels = q.options.map((o) => o.label);
              if (!labels.includes('Doğru') || !labels.includes('Yanlış')) {
                errors.push(`[Q_BOOLEAN] ${q.id} options must be Doğru and Yanlış`);
              }
              for (const wo of wrongOpts) {
                if (!q.distractorRationales[wo.id]) {
                  errors.push(`[Q_RATIONALE] ${q.id} missing distractor rationale for ${wo.id}`);
                }
              }
            } else if (q.type === 'fill') {
              if (correctOpts.length < 1 || wrongOpts.length > 0) {
                errors.push(`[Q_FILL] ${q.id} must have >=1 accepted answer options, all isCorrect=true`);
              }
              if (
                q.payload.normalizationPolicyVersion !== 'tr-nfc-v1' ||
                typeof q.payload.maxLength !== 'number' ||
                typeof q.payload.caseSensitive !== 'boolean' ||
                typeof q.payload.placeholder !== 'string'
              ) {
                errors.push(`[Q_FILL] ${q.id} payload must define placeholder, maxLength, caseSensitive, normalizationPolicyVersion='tr-nfc-v1'`);
              }
            } else if (q.type === 'ordering') {
              if (q.options.length < 3 || q.options.length > 4) {
                errors.push(`[Q_ORDERING] ${q.id} must have 3-4 items`);
              }
              const keys = q.options.map((o) => o.matchKey);
              const expectedKeys = q.options.map((_, i) => String(i + 1));
              if (JSON.stringify(keys) !== JSON.stringify(expectedKeys) || wrongOpts.length > 0) {
                errors.push(`[Q_ORDERING] ${q.id} items must all be isCorrect=true with matchKey='1'..'N'`);
              }
            } else if (q.type === 'matching') {
              if (q.options.length < 3) {
                errors.push(`[Q_MATCHING] ${q.id} must have >=3 pairs`);
              }
              const matchOptions = q.payload.matchOptions;
              if (!Array.isArray(matchOptions) || matchOptions.length < q.options.length) {
                errors.push(`[Q_MATCHING] ${q.id} payload.matchOptions must be array covering all match_key values`);
              } else {
                for (const opt of q.options) {
                  if (!opt.isCorrect || !opt.matchKey || !matchOptions.includes(opt.matchKey)) {
                    errors.push(`[Q_MATCHING] ${q.id} option ${opt.id} must be isCorrect=true with matchKey in matchOptions`);
                  }
                }
              }
            } else if (q.type === 'image') {
              const firstOpt = q.options[0];
              if (q.options.length !== 1 || !firstOpt || !firstOpt.isCorrect || !firstOpt.matchKey) {
                errors.push(`[Q_IMAGE] ${q.id} must have 1 correct answer_option with matchKey`);
              }
              const imgUrl = q.payload.imageUrl;
              const imgAlt = q.payload.imageAlt;
              const aspectRatio = q.payload.aspectRatio;
              const selectionMode = q.payload.selectionMode;
              const regionsParsed = z.array(ImageRegionSchema).min(2).safeParse(q.payload.regions);

              if (typeof imgUrl !== 'string' || !imgUrl.startsWith('lesson-media/')) {
                errors.push(`[Q_IMAGE] ${q.id} imageUrl must start with lesson-media/`);
              }
              if (typeof imgAlt !== 'string' || imgAlt.length < 10) {
                errors.push(`[Q_IMAGE] ${q.id} must provide descriptive Turkish imageAlt`);
              }
              if (typeof aspectRatio !== 'number' || aspectRatio <= 0) {
                errors.push(`[Q_IMAGE] ${q.id} must define positive aspectRatio`);
              }
              if (selectionMode !== 'region') {
                errors.push(`[Q_IMAGE] ${q.id} selectionMode must be 'region'`);
              }
              if (!regionsParsed.success) {
                errors.push(`[Q_IMAGE] ${q.id} invalid regions: ${regionsParsed.error.message}`);
              } else {
                const regionIds = new Set(regionsParsed.data.map((r) => r.regionId));
                if (q.options[0]?.matchKey && !regionIds.has(q.options[0].matchKey)) {
                  errors.push(`[Q_IMAGE] ${q.id} answer matchKey "${q.options[0].matchKey}" not found in regions`);
                }
              }
            }
          });
        }
      });
    });
  }

  for (const exp of EXPECTED_COURSES) {
    if (!seenSlugs.has(exp.slug)) {
      errors.push(`[MISSING_COURSE] Missing required course slug: ${exp.slug}`);
    }
    if ((imageQuestionsByCourse[exp.courseId] ?? 0) < 1) {
      errors.push(`[IMAGE_COVERAGE] Course ${exp.courseId} must include at least 1 image question`);
    }
    if ((youtubeBlocksByCourse[exp.courseId] ?? 0) < 1) {
      errors.push(`[YOUTUBE_COVERAGE] Course ${exp.courseId} must include at least 1 verified youtube block`);
    }
  }

  for (const qType of QUESTION_TYPES) {
    if (questionTypeCounts[qType] < MIN_QUESTION_TYPE_COUNTS[qType]) {
      errors.push(
        `[TYPE_COUNT] Question type "${qType}" count ${questionTypeCounts[qType]} < minimum ${MIN_QUESTION_TYPE_COUNTS[qType]}`,
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    stats: {
      courses: manifests.length,
      modules: moduleCount,
      lessons: lessonCount,
      blocks: blockCount,
      quizzes: quizCount,
      questions: questionCount,
      answerOptions: optionCount,
      questionTypeCounts,
      imageQuestionsByCourse,
      codeBlockCount,
      youtubeBlockCount,
    },
  };
}
