import { pbkdf2Async } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import type { LocalAuthCrypto, LocalPasswordVerifier } from './localAuthService';

const VERIFIER_CONFIG = { iterations: 600_000, keyLength: 32 } as const;
const DUMMY_SALT = utf8Bytes('beun-local-auth-dummy-salt-v1');
const DUMMY_VERIFIER = new Uint8Array(32);
// Crockford-style base32 without I, L, O, U so codes survive handwriting and phone typing.
const RECOVERY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export interface NativeCryptoDependencies {
  readonly randomBytes?: (length: number) => Uint8Array;
  readonly randomUUID?: () => string;
}

function expoCrypto(): typeof import('expo-crypto') {
  // Lazy require keeps Node-side compatibility tests free of native module boot.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-crypto') as typeof import('expo-crypto');
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64Encode(bytes: Uint8Array): string {
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    output += B64[a >> 2];
    output += B64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    output += b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    output += c === undefined ? '=' : B64[c & 63];
  }
  return output;
}

function base64Decode(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) return null;
  const clean = value.replace(/=+$/, '');
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    const index = B64.indexOf(char);
    if (index < 0) return null;
    buffer = (buffer << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

function utf8Bytes(value: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < value.length; i += 1) {
    let code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      }
    }
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return Uint8Array.from(bytes);
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

function base64Url(bytes: Uint8Array): string {
  return base64Encode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Native adapter compatible with the web Node PBKDF2-SHA256 verifier format. */
export class NativePasswordCrypto implements LocalAuthCrypto {
  private readonly randomBytes: (length: number) => Uint8Array;
  private readonly randomUUID: () => string;

  constructor(dependencies: NativeCryptoDependencies = {}) {
    this.randomBytes = dependencies.randomBytes ?? ((length) => expoCrypto().getRandomBytes(length));
    this.randomUUID = dependencies.randomUUID ?? (() => expoCrypto().randomUUID());
  }

  async createPasswordVerifier(password: string): Promise<LocalPasswordVerifier> {
    const salt = this.randomBytes(16);
    const verifier = await pbkdf2Async(sha256, utf8Bytes(password), salt, {
      c: VERIFIER_CONFIG.iterations,
      dkLen: VERIFIER_CONFIG.keyLength,
    });
    return {
      version: 1,
      salt: base64Encode(salt),
      verifier: base64Encode(verifier),
    };
  }

  async verifyPassword(password: string, stored: LocalPasswordVerifier | null): Promise<boolean> {
    if (!stored || stored.version !== 1) {
      const candidate = await pbkdf2Async(sha256, utf8Bytes(password), DUMMY_SALT, {
        c: VERIFIER_CONFIG.iterations,
        dkLen: VERIFIER_CONFIG.keyLength,
      });
      return constantTimeEqual(candidate, DUMMY_VERIFIER) && false;
    }
    const salt = base64Decode(stored.salt);
    const expected = base64Decode(stored.verifier);
    const candidate = await pbkdf2Async(sha256, utf8Bytes(password), salt ?? DUMMY_SALT, {
      c: VERIFIER_CONFIG.iterations,
      dkLen: VERIFIER_CONFIG.keyLength,
    });
    const target = expected ?? DUMMY_VERIFIER;
    return salt !== null && expected !== null && constantTimeEqual(candidate, target);
  }

  createSessionToken(): string {
    return base64Url(this.randomBytes(32));
  }

  digestSessionToken(token: string): string {
    return bytesToHex(sha256(utf8Bytes(token)));
  }

  createId(): string {
    return this.randomUUID();
  }

  createRecoveryCode(): string {
    // 256 is an exact multiple of 32, so byte % 32 is uniform.
    const bytes = this.randomBytes(8);
    let code = '';
    for (const byte of bytes) code += RECOVERY_ALPHABET[byte % 32];
    return code;
  }
}