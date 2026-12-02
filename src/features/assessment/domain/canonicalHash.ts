import type { QuizAnswerPayload, QuizId, QuestionId, Sha256Hex } from '@/contracts/models';

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT: readonly number[] = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

function utf8Encode(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      } else {
        bytes.push(0xef, 0xbf, 0xbd);
      }
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * Pure TypeScript FIPS 180-4 SHA-256 producing a 64-character lowercase hex digest.
 * Works identically across Hermes, React Native, Web, and Node without external deps.
 */
export function sha256Hex(input: string): Sha256Hex {
  const bytes = utf8Encode(input);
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

  let h0 = SHA256_INIT[0]!;
  let h1 = SHA256_INIT[1]!;
  let h2 = SHA256_INIT[2]!;
  let h3 = SHA256_INIT[3]!;
  let h4 = SHA256_INIT[4]!;
  let h5 = SHA256_INIT[5]!;
  let h6 = SHA256_INIT[6]!;
  let h7 = SHA256_INIT[7]!;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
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

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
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
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Normalizes a fill-in-the-blank answer according to `tr-nfc-v1`:
 * Unicode NFC, trim leading/trailing whitespace, collapse internal whitespace to ' ',
 * and when `!caseSensitive`, fold Turkish `İ -> i` and `I -> ı` before `tr-TR` lowercase.
 */
export function normalizeTurkishAnswer(text: string, caseSensitive: boolean = false): string {
  const nfcCollapsed = (text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  if (caseSensitive) {
    return nfcCollapsed;
  }
  return nfcCollapsed.replace(/İ/g, 'i').replace(/I/g, 'ı').toLocaleLowerCase('tr-TR');
}

function stableJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stableJsonValue);
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry !== undefined) {
        sorted[key] = stableJsonValue(entry);
      }
    }
    return sorted;
  }
  return value;
}

/** Produces a canonical JSON string with lexicographically sorted object keys. */
export function toCanonicalJson(value: unknown): string {
  return JSON.stringify(stableJsonValue(value));
}

/** Canonicalizes a single answer payload so unordered selections (`multiple`, `matching`) normalize deterministically. */
export function canonicalizeAnswerPayload(answer: QuizAnswerPayload): QuizAnswerPayload {
  switch (answer.type) {
    case 'single':
      return { type: 'single', selectedOptionId: answer.selectedOptionId };
    case 'boolean':
      return { type: 'boolean', selectedOptionId: answer.selectedOptionId };
    case 'multiple':
      return {
        type: 'multiple',
        selectedOptionIds: [...new Set(answer.selectedOptionIds)].sort((a, b) =>
          a < b ? -1 : a > b ? 1 : 0,
        ),
      };
    case 'fill':
      return { type: 'fill', text: answer.text };
    case 'ordering':
      return { type: 'ordering', orderedOptionIds: [...answer.orderedOptionIds] };
    case 'matching': {
      const pairs: Record<string, string> = {};
      for (const key of Object.keys(answer.pairs).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
        pairs[key] = answer.pairs[key]!;
      }
      return { type: 'matching', pairs };
    }
    case 'image':
      return answer.selection.kind === 'point'
        ? {
            type: 'image',
            selection: {
              kind: 'point',
              xNorm: answer.selection.xNorm,
              yNorm: answer.selection.yNorm,
            },
          }
        : {
            type: 'image',
            selection: {
              kind: 'region',
              regionId: answer.selection.regionId,
            },
          };
  }
}

/** Canonicalizes the entire submission answers map sorted by `questionId`. */
export function canonicalizeAnswersMap(
  answers: Readonly<Record<QuestionId, QuizAnswerPayload>>,
): Record<QuestionId, QuizAnswerPayload> {
  const sorted: Record<QuestionId, QuizAnswerPayload> = {};
  for (const questionId of Object.keys(answers).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const answer = answers[questionId];
    if (answer) {
      sorted[questionId] = canonicalizeAnswerPayload(answer);
    }
  }
  return sorted;
}

/**
 * Computes the deterministic lowercase hex SHA-256 `requestHash` over
 * `{ quizId, quizVersion, answers }` with sorted question keys, sorted `multiple` arrays,
 * and sorted `matching` keys.
 */
export function computeQuizRequestHash(input: {
  readonly quizId: QuizId;
  readonly quizVersion: number;
  readonly answers: Readonly<Record<QuestionId, QuizAnswerPayload>>;
}): Sha256Hex {
  const canonicalPayload = {
    quizId: input.quizId,
    quizVersion: input.quizVersion,
    answers: canonicalizeAnswersMap(input.answers),
  };
  return sha256Hex(toCanonicalJson(canonicalPayload));
}

function hashSeed32(seed: string): number {
  // FNV-1a 32-bit hash over UTF-8 bytes
  const bytes = utf8Encode(seed);
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i]!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash || 1;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic Fisher-Yates shuffle seeded by `questionId` (never mutates `items`).
 * Used for `ordering` questions so initial display order never leaks the canonical solution.
 */
export function seededShuffle<T>(items: readonly T[], questionId: QuestionId): T[] {
  const copy = [...items];
  const nextRand = mulberry32(hashSeed32(questionId));
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}
