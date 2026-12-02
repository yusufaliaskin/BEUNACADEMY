import { AppError, err, ok, type Result } from '@/contracts/errors';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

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

const INVALID_RESPONSE = new AppError({
  code: 'UNKNOWN',
  messageKey: 'project.invalidResponse',
  safeMessage: 'Mini proje yanıtı okunamadı.',
});
const NETWORK_ERROR = new AppError({
  code: 'NETWORK',
  messageKey: 'project.unavailable',
  safeMessage: 'Mini projelere şu anda ulaşılamıyor.',
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function stringList(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? value as string[] : null;
}

function parseProject(value: unknown, requireSolution: boolean): MiniProject | null {
  if (!isRecord(value)) return null;
  const { id, courseId, slug, title, description, level, starterCode, starterLanguage, expectedOutput } = value;
  if (typeof id !== 'string' || typeof courseId !== 'string' || typeof slug !== 'string') return null;
  if (typeof title !== 'string' || typeof description !== 'string' || typeof level !== 'string') return null;
  if (typeof starterCode !== 'string' || typeof starterLanguage !== 'string' || typeof expectedOutput !== 'string') return null;
  if (!isCount(value.estimatedMinutes)) return null;
  const goals = stringList(value.goals);
  const requirements = stringList(value.requirements);
  const hints = stringList(value.hints);
  const checklist = stringList(value.checklist);
  if (!goals || !requirements || !hints || !checklist) return null;
  if (!Array.isArray(value.steps) || !isRecord(value.progress)) return null;
  const steps: { title: string; description: string }[] = [];
  for (const step of value.steps) {
    if (!isRecord(step) || typeof step.title !== 'string' || typeof step.description !== 'string') return null;
    steps.push({ title: step.title, description: step.description });
  }
  const checked = value.progress.checkedIndexes;
  if (!Array.isArray(checked) || checked.some((index) => !isCount(index))) return null;
  if (typeof value.progress.completed !== 'boolean') return null;
  if (value.progress.updatedAt !== null && typeof value.progress.updatedAt !== 'string') return null;
  let solutionCode: string | undefined;
  let solutionLanguage: string | undefined;
  if (requireSolution) {
    if (typeof value.solutionCode !== 'string' || typeof value.solutionLanguage !== 'string') return null;
    solutionCode = value.solutionCode;
    solutionLanguage = value.solutionLanguage;
  }
  return {
    id,
    courseId,
    slug,
    title,
    description,
    level,
    estimatedMinutes: value.estimatedMinutes,
    goals,
    requirements,
    steps,
    starterCode,
    starterLanguage,
    hints,
    expectedOutput,
    checklist,
    ...(solutionCode !== undefined ? { solutionCode, solutionLanguage } : {}),
    progress: {
      checkedIndexes: checked as number[],
      completed: value.progress.completed,
      updatedAt: value.progress.updatedAt as string | null,
    },
  };
}

export interface LocalMiniProjectPort {
  listForCourse(courseSlug: string): Promise<Result<readonly MiniProject[]>>;
  get(projectSlug: string): Promise<Result<MiniProject>>;
  saveProgress(
    projectId: string,
    input: { readonly checkedIndexes: readonly number[]; readonly completed: boolean },
  ): Promise<Result<MiniProjectProgress>>;
  listMine(): Promise<Result<readonly MiniProject[]>>;
}

/** Guided mini projects over the local authority; completion is user-declared, never code-verified. */
export class LocalMiniProjectHttpRepository implements LocalMiniProjectPort {
  private readonly fetcher: FetchLike;

  constructor(options: { readonly fetcher?: FetchLike } = {}) {
    this.fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
  }

  private async request(path: string, init: RequestInit): Promise<Result<Record<string, unknown>>> {
    try {
      const response = await this.fetcher(path, {
        credentials: 'same-origin',
        redirect: 'error',
        ...init,
        headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      });
      if (!response.ok) {
        if (response.status === 401) {
          return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'project.sessionRequired', safeMessage: 'Bu işlem için giriş yapmanız gerekiyor.' }));
        }
        if (response.status === 404) {
          return err(new AppError({ code: 'NOT_FOUND', messageKey: 'project.notFound', safeMessage: 'Mini proje bulunamadı.' }));
        }
        if (response.status === 400) {
          return err(new AppError({ code: 'VALIDATION', messageKey: 'project.invalidInput', safeMessage: 'Proje bilgileri geçersiz.' }));
        }
        return err(NETWORK_ERROR);
      }
      const text = await response.text();
      if (text.length > 512_000) return err(INVALID_RESPONSE);
      const payload: unknown = JSON.parse(text);
      if (!isRecord(payload) || !isRecord(payload.data)) return err(INVALID_RESPONSE);
      return ok(payload.data);
    } catch {
      return err(NETWORK_ERROR);
    }
  }

  async listForCourse(courseSlug: string): Promise<Result<readonly MiniProject[]>> {
    if (!/^[a-z0-9-]{1,100}$/.test(courseSlug)) return err(INVALID_RESPONSE);
    const response = await this.request(`/api/public/courses/${encodeURIComponent(courseSlug)}/projects`, { method: 'GET' });
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const items = response.data.items.map((item) => parseProject(item, false));
    return items.some((item) => item === null) ? err(INVALID_RESPONSE) : ok(items as MiniProject[]);
  }

  async get(projectSlug: string): Promise<Result<MiniProject>> {
    if (!/^[a-z0-9-]{1,100}$/.test(projectSlug)) return err(INVALID_RESPONSE);
    const response = await this.request(`/api/public/projects/${encodeURIComponent(projectSlug)}`, { method: 'GET' });
    if (!response.ok) return response;
    const project = parseProject(response.data, true);
    return project ? ok(project) : err(INVALID_RESPONSE);
  }

  async saveProgress(
    projectId: string,
    input: { readonly checkedIndexes: readonly number[]; readonly completed: boolean },
  ): Promise<Result<MiniProjectProgress>> {
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(projectId)) return err(INVALID_RESPONSE);
    const response = await this.request(`/api/projects/${encodeURIComponent(projectId)}/progress`, {
      method: 'PUT',
      body: JSON.stringify({ checkedIndexes: input.checkedIndexes, completed: input.completed }),
    });
    if (!response.ok) return response;
    const checked = response.data.checkedIndexes;
    if (!Array.isArray(checked) || checked.some((index) => !isCount(index))) return err(INVALID_RESPONSE);
    if (typeof response.data.completed !== 'boolean') return err(INVALID_RESPONSE);
    return ok({
      checkedIndexes: checked as number[],
      completed: response.data.completed,
      updatedAt: typeof response.data.updatedAt === 'string' ? response.data.updatedAt : null,
    });
  }

  async listMine(): Promise<Result<readonly MiniProject[]>> {
    const response = await this.request('/api/me/projects', { method: 'GET' });
    if (!response.ok) return response;
    if (!Array.isArray(response.data.items)) return err(INVALID_RESPONSE);
    const items = response.data.items.map((item) => parseProject(item, false));
    return items.some((item) => item === null) ? err(INVALID_RESPONSE) : ok(items as MiniProject[]);
  }
}
