import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError, err, ok, type Result } from '@/contracts/errors';
import type { Database } from '@/data/supabase/database.types';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';
import { mapSupabaseError } from '@/services/supabase/errorMapper';
import { sha256Utf8Hex } from '@/storage/beun/beunSecurity';

export type TextDownloadScope = { readonly kind: 'course' | 'module' | 'lesson'; readonly id: string };
export interface TextManifestRequest { readonly courseId: string; readonly scope: TextDownloadScope; readonly expectedContentVersion?: number }
export interface VerifiedTextManifest { readonly snapshot: string; readonly sha256: string; readonly manifest: TextManifest }
export interface TextManifest {
  readonly schemaVersion: 1; readonly accountId: string; readonly scope: TextDownloadScope;
  readonly limitations: { readonly quiz: 'not_included'; readonly media: 'not_included'; readonly references: 'text_only_not_fetched' };
  readonly course: { readonly id: string; readonly slug: string; readonly title: string; readonly content_version: number };
  readonly modules: readonly { readonly id: string; readonly course_id: string; readonly name: string; readonly position: number;
    readonly lessons: readonly { readonly id: string; readonly module_id: string; readonly title: string; readonly type: string;
      readonly position: number; readonly completion_rule: string; readonly blocks: readonly { readonly id: string; readonly type: string;
        readonly position: number; readonly payload: Readonly<Record<string, unknown>> }[] }[] }[];
}
const LIMIT = 5 * 1024 * 1024;
const fields: Record<string, readonly string[]> = {
  heading: ['text', 'level'], paragraph: ['text'], markdown: ['text'], callout: ['title', 'text'],
  bullets: ['points'], steps: ['steps'], code: ['language', 'code', 'filename'],
  practice: ['objective', 'requirements', 'deliverables'],
};
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const keys = (v: Record<string, unknown>, allowed: readonly string[]) => Object.keys(v).every((k) => allowed.includes(k)) && allowed.every((k) => Object.prototype.hasOwnProperty.call(v, k));
function str(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  for (let i = 0; i < v.length; i += 1) {
    const c = v.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = v.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (c >= 0xdc00 && c <= 0xdfff) return false;
  }
  return true;
}
const id = (v: unknown): v is string => str(v) && v.length > 0 && v.length <= 200;
const position = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const maybeText = (v: unknown) => v === null || str(v);
const stringArray = (v: unknown) => v === null || (Array.isArray(v) && v.every(str));
function validPayload(type: string, value: unknown): boolean {
  if (!record(value) || !Object.prototype.hasOwnProperty.call(fields, type) || !keys(value, fields[type]!)) return false;
  switch (type) {
    case 'heading': return maybeText(value.text) && (value.level === null || (typeof value.level === 'number' && Number.isFinite(value.level)));
    case 'paragraph': case 'markdown': return maybeText(value.text);
    case 'callout': return maybeText(value.title) && maybeText(value.text);
    case 'bullets': return stringArray(value.points);
    case 'steps': return Array.isArray(value.steps) && value.steps.every((v: unknown) => record(v) && keys(v, ['title', 'description']) && str(v.title) && str(v.description));
    case 'code': return maybeText(value.language) && maybeText(value.code) && maybeText(value.filename);
    case 'practice': return maybeText(value.objective) && stringArray(value.requirements) && stringArray(value.deliverables);
    default: return false;
  }
}
function validManifest(value: unknown, accountId: string, input: TextManifestRequest): value is TextManifest {
  if (!record(value) || !keys(value, ['schemaVersion','accountId','scope','limitations','course','modules']) || value.schemaVersion !== 1 || value.accountId !== accountId ||
    !record(value.scope) || !keys(value.scope, ['kind','id']) || value.scope.kind !== input.scope.kind || value.scope.id !== input.scope.id ||
    !record(value.limitations) || !keys(value.limitations, ['quiz','media','references']) || value.limitations.quiz !== 'not_included' || value.limitations.media !== 'not_included' || value.limitations.references !== 'text_only_not_fetched' ||
    !record(value.course) || !keys(value.course, ['id','slug','title','content_version']) || value.course.id !== input.courseId || !id(value.course.id) || !str(value.course.slug) || !str(value.course.title) ||
    !Number.isSafeInteger(value.course.content_version) || (value.course.content_version as number) < 1 ||
    (input.expectedContentVersion !== undefined && value.course.content_version !== input.expectedContentVersion) || !Array.isArray(value.modules) || value.modules.length < 1 || value.modules.length > 500) return false;
  const moduleIds = new Set<string>(); const lessonIds = new Set<string>(); const blockIds = new Set<string>();
  let lessons = 0; let blocks = 0;
  for (const m of value.modules) {
    if (!record(m) || !keys(m, ['id','course_id','name','position','lessons']) || !id(m.id) || moduleIds.has(m.id) || m.course_id !== input.courseId || !str(m.name) || !position(m.position) || !Array.isArray(m.lessons) || !m.lessons.length) return false;
    moduleIds.add(m.id);
    for (const l of m.lessons) {
      if (++lessons > 500 || !record(l) || !keys(l, ['id','module_id','title','type','position','completion_rule','blocks']) || !id(l.id) || lessonIds.has(l.id) || l.module_id !== m.id || !str(l.title) || !['reading','practice'].includes(l.type as string) || !position(l.position) || !['view','quiz_pass'].includes(l.completion_rule as string) || !Array.isArray(l.blocks) || !l.blocks.length) return false;
      lessonIds.add(l.id);
      for (const b of l.blocks) {
        if (++blocks > 5000 || !record(b) || !keys(b, ['id','type','position','payload']) || !id(b.id) || blockIds.has(b.id) || !str(b.type) || !position(b.position) || !validPayload(b.type, b.payload)) return false;
        blockIds.add(b.id);
      }
    }
  }
  if (input.scope.kind === 'course') return input.scope.id === input.courseId;
  if (input.scope.kind === 'module') return moduleIds.size === 1 && moduleIds.has(input.scope.id);
  return moduleIds.size === 1 && lessonIds.size === 1 && lessonIds.has(input.scope.id);
}
export function verifyStoredTextSnapshot(snapshot: string, sha256: string, accountId: string, input: TextManifestRequest): TextManifest | null {
  if (!str(snapshot) || snapshot.length > LIMIT || new TextEncoder().encode(snapshot).byteLength > LIMIT ||
      !/^[a-f0-9]{64}$/.test(sha256) || sha256Utf8Hex(snapshot) !== sha256) return null;
  try {
    const parsed: unknown = JSON.parse(snapshot);
    return validManifest(parsed, accountId, input) ? parsed : null;
  } catch { return null; }
}
export class TextDownloadManifestService {
  constructor(private readonly options: { readonly accountScope: AccountScopeManager; readonly client?: SupabaseClient<Database> }) {}
  async fetchVerifiedTextManifest(input: TextManifestRequest): Promise<Result<VerifiedTextManifest>> {
    const invalid = () => err(new AppError({ code: 'VALIDATION', messageKey: 'downloads.invalidTextManifest', safeMessage: 'Metin içeriği doğrulanamadı.', causeCode: 'INVALID_TEXT_MANIFEST' }));
    if (!id(input.courseId) || !id(input.scope?.id) || !['course','module','lesson'].includes(input.scope.kind) ||
      (input.expectedContentVersion !== undefined && (!Number.isSafeInteger(input.expectedContentVersion) || input.expectedContentVersion < 1))) return invalid();
    const clientRes = this.options.client ? ok(this.options.client) : getSupabaseClient();
    if (!clientRes.ok) return clientRes;
    const client = clientRes.data; const scope = this.options.accountScope;
    const { epoch, signal } = scope.captureRequestContext(); const accountId = scope.getAccountId();
    const aborted = () => err(new AppError({ code: 'NETWORK', messageKey: 'error.aborted', safeMessage: 'Hesap değişti.', causeCode: 'ABORT_ERR', retryable: false }));
    if (!accountId) return err(new AppError({ code: 'AUTH_REQUIRED', messageKey: 'error.authRequired', safeMessage: 'Oturum açmanız gerekiyor.' }));
    try {
      const session = await client.auth.getSession();
      if (scope.isStale(epoch, signal)) return aborted();
      if (session.error) return err(mapSupabaseError(session.error));
      if (session.data.session?.user.id !== accountId) return aborted();
      const result = await client.rpc('get_course_text_download_manifest', { p_course_id: input.courseId, p_scope: input.scope.kind, p_scope_id: input.scope.id }).abortSignal(signal);
      if (scope.isStale(epoch, signal)) return aborted();
      if (result.error) return err(mapSupabaseError(result.error));
      const data = result.data;
      if (!record(data) || !keys(data, ['snapshot','sha256']) || !str(data.snapshot) || data.snapshot.length > LIMIT || new TextEncoder().encode(data.snapshot).byteLength > LIMIT || !str(data.sha256) || !/^[a-f0-9]{64}$/.test(data.sha256) || sha256Utf8Hex(data.snapshot) !== data.sha256) return invalid();
      let parsed: unknown; try { parsed = JSON.parse(data.snapshot); } catch { return invalid(); }
      if (!validManifest(parsed, accountId, input) || scope.isStale(epoch, signal)) return invalid();
      return ok({ snapshot: data.snapshot, sha256: data.sha256, manifest: parsed });
    } catch (error) { return scope.isStale(epoch, signal) ? aborted() : err(mapSupabaseError(error)); }
  }
}
