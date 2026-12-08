import type { LessonBlock, LessonId } from '@/contracts/models';
import { isYouTubeVideoId } from '@/features/media/youtubeEmbed';
import { parseYouTubeVideoSource } from '@/features/media/youtubeSource';

const UNSAFE_URI_SCHEME_RE = /^(javascript|data|vbscript|file|blob):/i;
const SAFE_HTTP_SCHEME_RE = /^https?:\/\//i;
const HAS_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

/** Locally tolerated YouTube lesson block, not part of the frozen contract union yet. */
export interface YouTubeLessonBlock {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly position: number;
  readonly type: 'youtube';
  readonly videoId: string;
  readonly title: string | null;
}

/** Online course material (admin-managed resource card), not yet in the frozen contract union. */
export interface ResourceLessonBlock {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly position: number;
  readonly type: 'resource';
  readonly title: string;
  readonly uri: string;
  readonly description: string | null;
}

/** In-lesson quiz pointer appended by the studio quiz builder. */
export interface QuizLinkLessonBlock {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly position: number;
  readonly type: 'quiz_link';
  readonly quizId: string;
  readonly title: string | null;
  readonly description: string | null;
}

export interface TableLessonBlock {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly position: number;
  readonly type: 'table';
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly caption: string | null;
}

export interface ExpandableLessonBlock {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly position: number;
  readonly type: 'expandable';
  readonly title: string;
  readonly text: string;
}

export interface TermLessonBlock {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly position: number;
  readonly type: 'term';
  readonly term: string;
  readonly definition: string;
}

export interface KnowledgeCheckLessonBlock {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly position: number;
  readonly type: 'knowledge_check';
  readonly question: string;
  readonly options: readonly { readonly label: string; readonly correct: boolean }[];
  readonly explanation: string | null;
}

export interface PredictLessonBlock {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly position: number;
  readonly type: 'predict';
  readonly code: string;
  readonly language: string;
  readonly expectedOutput: string;
  readonly explanation: string | null;
}

export interface SummaryLessonBlock {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly position: number;
  readonly type: 'summary';
  readonly points: readonly string[];
}

export interface ReferencesLessonBlock {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly position: number;
  readonly type: 'references';
  readonly items: readonly { readonly title: string; readonly url: string }[];
}

export interface ComparisonLessonBlock {
  readonly id: string;
  readonly lessonId: LessonId;
  readonly position: number;
  readonly type: 'comparison';
  readonly leftTitle: string;
  readonly rightTitle: string;
  readonly rows: readonly { readonly label: string; readonly left: string; readonly right: string }[];
}

export type ParsedLessonBlock = LessonBlock | YouTubeLessonBlock | ResourceLessonBlock | QuizLinkLessonBlock | TableLessonBlock | ExpandableLessonBlock | TermLessonBlock | KnowledgeCheckLessonBlock | PredictLessonBlock | SummaryLessonBlock | ReferencesLessonBlock | ComparisonLessonBlock;

/** Accepts either a bare 11-character ID or a supported public YouTube URL. */
export function resolveYouTubeVideoId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  if (isYouTubeVideoId(value)) return value;
  return parseYouTubeVideoSource(value)?.videoId ?? null;
}

/**
 * Validates that a media/content URI is safe for rendering (blocks javascript:, data:,
 * vbscript:, protocol-relative //, backslash bypasses, and control-character obfuscation).
 */
export function isSafeMediaUri(rawUri: string | null | undefined): boolean {
  if (typeof rawUri !== 'string') return false;
  // Strip ASCII control characters and whitespace before scheme inspection
  const cleaned = rawUri.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!cleaned) return false;
  if (cleaned.includes('\\')) return false;
  if (cleaned.startsWith('//')) return false;
  if (UNSAFE_URI_SCHEME_RE.test(cleaned)) return false;
  if (cleaned.startsWith('storage://course-media/')) {
    return /^storage:\/\/course-media\/[A-Za-z0-9/_.-]+\.(?:mp4|webm|mov|m4v)$/i.test(cleaned) &&
      !cleaned.includes('..');
  }

  if (HAS_SCHEME_RE.test(cleaned)) {
    return SAFE_HTTP_SCHEME_RE.test(cleaned);
  }

  // Relative path / storage key (e.g. "lesson-media/course-1/diagram.png" or "/assets/...")
  return true;
}

/** Returns a trimmed safe URI or null if unsafe/empty. */
export function sanitizeMediaUri(rawUri: string | null | undefined): string | null {
  if (!isSafeMediaUri(rawUri)) return null;
  return rawUri!.trim();
}

export interface RawLessonBlockInput {
  readonly id: string;
  readonly lesson_id?: string;
  readonly lessonId?: string;
  readonly position: number;
  readonly type: string;
  readonly payload_json?: unknown;
  readonly payload?: unknown;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

/**
 * Validates and normalizes a raw lesson block into the locked `LessonBlock` union.
 * Unsafe URIs in `image` blocks fall back to `unknown`; unsafe `video.uri` is stripped to `null`.
 */
export function parseLessonBlock(raw: RawLessonBlockInput): ParsedLessonBlock {
  const lessonId = raw.lessonId ?? raw.lesson_id ?? '';
  const base = {
    id: raw.id,
    lessonId,
    position: Number.isFinite(raw.position) ? raw.position : 0,
  };
  const payload = asRecord(raw.payload_json ?? raw.payload);

  switch (raw.type) {
    case 'heading': {
      const rawLevel = typeof payload.level === 'number' ? Math.trunc(payload.level) : 2;
      const level = Math.min(6, Math.max(1, rawLevel));
      return {
        ...base,
        type: 'heading',
        level,
        text: typeof payload.text === 'string' ? payload.text : '',
      };
    }
    case 'paragraph':
    case 'markdown':
      return {
        ...base,
        type: raw.type,
        text: typeof payload.text === 'string' ? payload.text : '',
      };
    case 'callout':
      return {
        ...base,
        type: 'callout',
        title: typeof payload.title === 'string' ? payload.title : null,
        text: typeof payload.text === 'string' ? payload.text : '',
      };
    case 'bullets':
      return {
        ...base,
        type: 'bullets',
        points: asStringArray(payload.points),
      };
    case 'steps': {
      const rawSteps = Array.isArray(payload.steps) ? payload.steps : [];
      const steps = rawSteps
        .map((step) => asRecord(step))
        .filter((step) => typeof step.title === 'string' || typeof step.description === 'string')
        .map((step) => ({
          title: typeof step.title === 'string' ? step.title : '',
          description: typeof step.description === 'string' ? step.description : '',
        }));
      return {
        ...base,
        type: 'steps',
        steps,
      };
    }
    case 'flashcards': {
      const rawCards = Array.isArray(payload.cards) ? payload.cards : [];
      const cards = rawCards
        .map((card) => asRecord(card))
        .filter((card) => typeof card.front === 'string' && typeof card.back === 'string')
        .map((card) => ({
          ...(typeof card.id === 'string' ? { id: card.id } : {}),
          front: card.front as string,
          back: card.back as string,
        }));
      return {
        ...base,
        type: 'flashcards',
        cards,
      };
    }
    case 'code':
      return {
        ...base,
        type: 'code',
        language: typeof payload.language === 'string' ? payload.language : 'text',
        code: typeof payload.code === 'string' ? payload.code : '',
        filename: typeof payload.filename === 'string' ? payload.filename : null,
      };
    case 'video':
      return {
        ...base,
        type: 'video',
        provider: typeof payload.provider === 'string' ? payload.provider : 'native',
        videoId: typeof payload.videoId === 'string' ? payload.videoId : null,
        uri: sanitizeMediaUri(typeof payload.uri === 'string' ? payload.uri : null),
        caption: typeof payload.caption === 'string' ? payload.caption : null,
      };
    case 'youtube': {
      const videoId = resolveYouTubeVideoId(
        payload.videoId ?? payload.video_id ?? payload.youtubeUrl ?? payload.youtube_url ?? payload.url ?? payload.uri,
      );
      if (!videoId) {
        return {
          ...base,
          type: 'unknown',
          rawType: 'youtube',
        };
      }
      return {
        ...base,
        type: 'youtube',
        videoId,
        title:
          typeof payload.title === 'string'
            ? payload.title
            : typeof payload.caption === 'string'
              ? payload.caption
              : null,
      };
    }
    case 'image': {
      const safeSrc = sanitizeMediaUri(typeof payload.src === 'string' ? payload.src : null);
      if (!safeSrc) {
        return {
          ...base,
          type: 'unknown',
          rawType: 'image',
        };
      }
      return {
        ...base,
        type: 'image',
        src: safeSrc,
        alt: typeof payload.alt === 'string' ? payload.alt : '',
        caption: typeof payload.caption === 'string' ? payload.caption : null,
      };
    }
    case 'resource': {
      const uri = sanitizeMediaUri(typeof payload.uri === 'string' ? payload.uri : null);
      if (!uri) {
        return { ...base, type: 'unknown', rawType: 'resource' };
      }
      return {
        ...base,
        type: 'resource',
        title: typeof payload.title === 'string' && payload.title.trim() ? payload.title : 'Ders Materyali',
        uri,
        description: typeof payload.description === 'string' ? payload.description : null,
      };
    }
    case 'table': {
      const headers = asStringArray(payload.headers);
      const rawRows = Array.isArray(payload.rows) ? payload.rows : [];
      const rows = rawRows
        .filter((row): row is unknown[] => Array.isArray(row))
        .map((row) => row.map((cell) => (typeof cell === 'string' ? cell : String(cell ?? ''))))
        .filter((row) => row.length === headers.length);
      if (headers.length === 0 || rows.length === 0) {
        return { ...base, type: 'unknown', rawType: 'table' };
      }
      return {
        ...base,
        type: 'table',
        headers,
        rows,
        caption: typeof payload.caption === 'string' ? payload.caption : null,
      };
    }
    case 'expandable':
      return {
        ...base,
        type: 'expandable',
        title: typeof payload.title === 'string' && payload.title ? payload.title : 'Ayrıntılı açıklama',
        text: typeof payload.text === 'string' ? payload.text : '',
      };
    case 'term': {
      const term = typeof payload.term === 'string' ? payload.term.trim() : '';
      const definition = typeof payload.definition === 'string' ? payload.definition.trim() : '';
      if (!term || !definition) return { ...base, type: 'unknown', rawType: 'term' };
      return { ...base, type: 'term', term, definition };
    }
    case 'knowledge_check': {
      const question = typeof payload.question === 'string' ? payload.question.trim() : '';
      const rawOptions = Array.isArray(payload.options) ? payload.options : [];
      const options = rawOptions
        .map((option) => asRecord(option))
        .filter((option) => typeof option.label === 'string' && option.label.trim())
        .map((option) => ({ label: (option.label as string).trim(), correct: option.correct === true }))
        .slice(0, 6);
      if (!question || options.length < 2 || !options.some((option) => option.correct)) {
        return { ...base, type: 'unknown', rawType: 'knowledge_check' };
      }
      return {
        ...base,
        type: 'knowledge_check',
        question,
        options,
        explanation: typeof payload.explanation === 'string' ? payload.explanation : null,
      };
    }
    case 'predict':
      return {
        ...base,
        type: 'predict',
        code: typeof payload.code === 'string' ? payload.code : '',
        language: typeof payload.language === 'string' ? payload.language : 'text',
        expectedOutput: typeof payload.expectedOutput === 'string' ? payload.expectedOutput : '',
        explanation: typeof payload.explanation === 'string' ? payload.explanation : null,
      };
    case 'summary': {
      const points = asStringArray(payload.points);
      if (points.length === 0) return { ...base, type: 'unknown', rawType: 'summary' };
      return { ...base, type: 'summary', points };
    }
    case 'references': {
      const rawItems = Array.isArray(payload.items) ? payload.items : [];
      const items = rawItems
        .map((item) => asRecord(item))
        .filter((item) => typeof item.title === 'string' && typeof item.url === 'string' && sanitizeMediaUri(item.url as string))
        .map((item) => ({ title: item.title as string, url: item.url as string }))
        .slice(0, 12);
      if (items.length === 0) return { ...base, type: 'unknown', rawType: 'references' };
      return { ...base, type: 'references', items };
    }
    case 'comparison': {
      const leftTitle = typeof payload.leftTitle === 'string' ? payload.leftTitle : '';
      const rightTitle = typeof payload.rightTitle === 'string' ? payload.rightTitle : '';
      const rawRows = Array.isArray(payload.rows) ? payload.rows : [];
      const rows = rawRows
        .map((row) => asRecord(row))
        .filter((row) => typeof row.left === 'string' && typeof row.right === 'string')
        .map((row) => ({
          label: typeof row.label === 'string' ? row.label : '',
          left: row.left as string,
          right: row.right as string,
        }))
        .slice(0, 20);
      if (!leftTitle || !rightTitle || rows.length === 0) {
        return { ...base, type: 'unknown', rawType: 'comparison' };
      }
      return { ...base, type: 'comparison', leftTitle, rightTitle, rows };
    }
    case 'quiz_link': {
      const quizId = typeof payload.quizId === 'string' ? payload.quizId : '';
      if (!/^[A-Za-z0-9_-]{1,150}$/.test(quizId)) {
        return { ...base, type: 'unknown', rawType: 'quiz_link' };
      }
      return {
        ...base,
        type: 'quiz_link',
        quizId,
        title: typeof payload.title === 'string' && payload.title ? payload.title : null,
        description: typeof payload.description === 'string' ? payload.description : null,
      };
    }
    case 'practice':
      return {
        ...base,
        type: 'practice',
        objective: typeof payload.objective === 'string' ? payload.objective : '',
        requirements: asStringArray(payload.requirements),
        deliverables: asStringArray(payload.deliverables),
      };
    default:
      return {
        ...base,
        type: 'unknown',
        rawType: typeof raw.type === 'string' ? raw.type : 'unknown',
      };
  }
}

/** Parses and sorts raw lesson blocks by ascending `position`. */
export function sanitizeLessonBlocks(
  blocks: readonly RawLessonBlockInput[],
): readonly ParsedLessonBlock[] {
  return [...blocks]
    .sort((a, b) => a.position - b.position)
    .map(parseLessonBlock);
}

export interface ResolvableLessonRef {
  readonly id: LessonId;
  readonly locked?: boolean;
}

export interface ResolveLastLessonOptions {
  readonly completedLessonIds?: readonly LessonId[];
  readonly isLessonAccessible?: (lesson: ResolvableLessonRef) => boolean;
}

/**
 * Resolves the active resume lesson ID for a course, falling back cleanly to the next
 * valid accessible lesson if `lastLessonId` was deleted or locked in a newer revision.
 */
export function resolveLastLessonId(
  modules: readonly { readonly lessons: readonly ResolvableLessonRef[] }[],
  lastLessonId: LessonId | null | undefined,
  options: ResolveLastLessonOptions = {},
): LessonId | null {
  const ordered: ResolvableLessonRef[] = [];
  for (const mod of modules) {
    for (const lesson of mod.lessons) {
      ordered.push(lesson);
    }
  }
  if (ordered.length === 0) return null;

  const completedSet = new Set(options.completedLessonIds ?? []);
  const isAccessible = (lesson: ResolvableLessonRef): boolean =>
    !lesson.locked && (options.isLessonAccessible ? options.isLessonAccessible(lesson) : true);

  if (lastLessonId) {
    const idx = ordered.findIndex((l) => l.id === lastLessonId);
    if (idx !== -1) {
      const current = ordered[idx]!;
      if (isAccessible(current)) {
        return current.id;
      }
      // Locked: advance to next accessible incomplete lesson, or next accessible lesson
      const forward = ordered.slice(idx + 1).filter(isAccessible);
      const nextIncomplete = forward.find((l) => !completedSet.has(l.id));
      if (nextIncomplete) return nextIncomplete.id;
      if (forward[0]) return forward[0].id;
    }
  }

  const accessible = ordered.filter(isAccessible);
  if (accessible.length === 0) return null;
  const firstIncomplete = accessible.find((l) => !completedSet.has(l.id));
  return firstIncomplete ? firstIncomplete.id : accessible[0]!.id;
}
