import { AppError } from '@/contracts/errors';
import { BEUN_READER_VERSION, type Sha256Hex } from '@/contracts/models';

export const MAX_BEUN_PACKAGE_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_BEUN_ENTRY_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_BEUN_ENTRIES = 500;

const FORBIDDEN_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.sh',
  '.bash',
  '.zsh',
  '.bat',
  '.cmd',
  '.ps1',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.apk',
  '.dex',
  '.jar',
  '.html',
  '.htm',
  '.wasm',
]);

const FORBIDDEN_KEYS = new Set([
  'is_correct',
  'iscorrect',
  'match_key',
  'matchkey',
  'service_role',
  'servicerole',
  'supabase_service_role_key',
  'access_token',
  'accesstoken',
  'refresh_token',
  'refreshtoken',
  'oauth_token',
  'oauthtoken',
  'id_token',
  'idtoken',
  'password',
  'raw_password',
]);

const FORBIDDEN_CONTENT_PATTERNS: readonly RegExp[] = [
  /<\s*script\b/i,
  /\bjavascript\s*:/i,
  /\beval\s*\(/i,
  /\bnew\s+Function\s*\(/i,
  /\bon(?:load|error|click)\s*=/i,
  /\bsb_secret_[a-zA-Z0-9_-]+/i,
  /\bservice_role\b/i,
  /\bsupabase_service_role_key\b/i,
  /\baccess_token\b/i,
  /\brefresh_token\b/i,
  /\bis_correct\b/i,
  /\bmatch_key\b/i,
];

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/** Standard FIPS 180-4 SHA-256 over raw byte arrays (portable across Hermes/RN/Web/Node). */
export function sha256BytesHex(bytes: Uint8Array): Sha256Hex {
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export function sha256Utf8Hex(input: string): Sha256Hex {
  return sha256BytesHex(new TextEncoder().encode(input));
}

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function encodeBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHABET[(triple >> 18) & 0x3f]!;
    out += B64_ALPHABET[(triple >> 12) & 0x3f]!;
    out += i + 1 < bytes.length ? B64_ALPHABET[(triple >> 6) & 0x3f]! : '=';
    out += i + 2 < bytes.length ? B64_ALPHABET[triple & 0x3f]! : '=';
  }
  return out;
}

export function decodeBase64(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (clean.length % 4 !== 0) {
    throw new AppError({
      code: 'VALIDATION',
      messageKey: 'beun.invalidBase64',
      safeMessage: 'Paket içeriği geçersiz kodlama içeriyor.',
      retryable: false,
      causeCode: 'BEUN_INVALID_ENCODING',
    });
  }
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - padding);
  let outIdx = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_ALPHABET.indexOf(clean[i]!);
    const c1 = B64_ALPHABET.indexOf(clean[i + 1]!);
    const c2 = clean[i + 2] === '=' ? 0 : B64_ALPHABET.indexOf(clean[i + 2]!);
    const c3 = clean[i + 3] === '=' ? 0 : B64_ALPHABET.indexOf(clean[i + 3]!);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
      throw new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.invalidBase64',
        safeMessage: 'Paket içeriği bozuk base64 karakteri içeriyor.',
        retryable: false,
        causeCode: 'BEUN_INVALID_ENCODING',
      });
    }
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (outIdx < out.length) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < out.length) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < out.length) out[outIdx++] = triple & 0xff;
  }
  return out;
}

export function sanitizeSlugSegment(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-');
  if (!cleaned) {
    throw new AppError({
      code: 'VALIDATION',
      messageKey: 'beun.invalidIdentifier',
      safeMessage: 'Geçersiz paket kimliği.',
      retryable: false,
      causeCode: 'BEUN_INVALID_ID',
    });
  }
  return cleaned;
}

export function buildBeunPackageFileName(
  courseId: string,
  contentVersion: number,
  packageId: string,
): string {
  const safeCourse = sanitizeSlugSegment(courseId);
  const safePkg = sanitizeSlugSegment(packageId);
  const version = Math.max(1, Math.trunc(contentVersion));
  return `${safeCourse}-v${version}-${safePkg}.beun`;
}

export function assertSafeBeunEntryPath(entryPath: string): void {
  if (
    !entryPath ||
    entryPath.length > 240 ||
    entryPath.includes('\0') ||
    entryPath.includes('\\') ||
    entryPath.startsWith('/') ||
    /^[a-zA-Z]:/.test(entryPath) ||
    /[\x00-\x1f\x7f]/.test(entryPath)
  ) {
    throw new AppError({
      code: 'VALIDATION',
      messageKey: 'beun.pathTraversal',
      safeMessage: 'Paket içinde güvenli olmayan dosya yolu tespit edildi.',
      retryable: false,
      causeCode: 'BEUN_PATH_TRAVERSAL',
      details: { path: entryPath.slice(0, 80) },
    });
  }

  const segments = entryPath.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      throw new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.pathTraversal',
        safeMessage: 'Paket içinde üst dizine çıkan dosya yolu tespit edildi.',
        retryable: false,
        causeCode: 'BEUN_PATH_TRAVERSAL',
        details: { path: entryPath.slice(0, 80) },
      });
    }
  }

  const lastSegment = segments[segments.length - 1]!.toLowerCase();
  const dotIdx = lastSegment.lastIndexOf('.');
  if (dotIdx >= 0) {
    const ext = lastSegment.slice(dotIdx);
    if (FORBIDDEN_EXTENSIONS.has(ext)) {
      throw new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.forbiddenExecutable',
        safeMessage: 'Paket içinde çalıştırılabilir dosya türüne izin verilmez.',
        retryable: false,
        causeCode: 'BEUN_FORBIDDEN_CONTENT',
        details: { extension: ext },
      });
    }
  }
}

export function assertSafeBeunText(text: string, contextPath: string): void {
  for (const pattern of FORBIDDEN_CONTENT_PATTERNS) {
    if (pattern.test(text)) {
      throw new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.forbiddenContent',
        safeMessage: 'Paket içeriğinde yasaklı gizli anahtar, cevap anahtarı veya betik tespit edildi.',
        retryable: false,
        causeCode: 'BEUN_FORBIDDEN_CONTENT',
        details: { path: contextPath },
      });
    }
  }
}

export function assertSafeBeunObject(value: unknown, contextPath: string, depth = 0): void {
  if (depth > 20 || value === null || value === undefined) return;
  if (typeof value === 'string') {
    assertSafeBeunText(value, contextPath);
    return;
  }
  if (typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) {
      assertSafeBeunObject(item, contextPath, depth + 1);
    }
    return;
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key.toLowerCase())) {
      throw new AppError({
        code: 'VALIDATION',
        messageKey: 'beun.forbiddenKey',
        safeMessage: 'Paket içinde yasaklı gizli anahtar veya cevap anahtarı alanı tespit edildi.',
        retryable: false,
        causeCode: 'BEUN_FORBIDDEN_CONTENT',
        details: { path: contextPath, key },
      });
    }
    assertSafeBeunObject(nested, contextPath, depth + 1);
  }
}

export function compareSemver(left: string, right: string): number {
  const parse = (v: string): [number, number, number] => {
    const parts = v.trim().split('.').map((p) => Number.parseInt(p, 10));
    if (parts.length < 1 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
      return [0, 0, 0];
    }
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
  };
  const [l0, l1, l2] = parse(left);
  const [r0, r1, r2] = parse(right);
  if (l0 !== r0) return l0 - r0;
  if (l1 !== r1) return l1 - r1;
  return l2 - r2;
}

export function isReaderVersionSupported(
  minimumReaderVersion: string,
  readerVersion: string = BEUN_READER_VERSION,
): boolean {
  if (!/^\d+\.\d+\.\d+$/.test(minimumReaderVersion)) {
    return false;
  }
  return compareSemver(readerVersion, minimumReaderVersion) >= 0;
}
