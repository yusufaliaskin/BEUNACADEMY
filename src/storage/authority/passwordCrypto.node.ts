import {
  createHash,
  pbkdf2,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import type { LocalAuthCrypto, LocalPasswordVerifier } from './localAuthService';

const PASSWORD_VERIFIER_CONFIGS: Readonly<Record<number, { readonly iterations: number; readonly keyLength: number }>> = {
  1: { iterations: 600_000, keyLength: 32 },
};
const DUMMY_SALT = Buffer.from('beun-local-auth-dummy-salt-v1', 'utf8');
const DUMMY_VERIFIER = Buffer.alloc(32);
// Crockford-style base32 without I, L, O, U so codes survive handwriting and phone typing.
const RECOVERY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function derive(password: string, salt: Buffer, iterations: number, keyLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    pbkdf2(password, salt, iterations, keyLength, 'sha256', (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function decodeVerifier(value: string, expectedLength: number): Buffer | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const decoded = Buffer.from(value, 'base64');
  return decoded.length === expectedLength ? decoded : null;
}

function decodeSalt(value: string): Buffer | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const decoded = Buffer.from(value, 'base64');
  return decoded.length >= 16 && decoded.length <= 64 ? decoded : null;
}

/** Node adapter for tests and the authorized local loopback runtime. */
export class NodePasswordCrypto implements LocalAuthCrypto {
  static readonly CURRENT_VERIFIER_VERSION = 1;

  async createPasswordVerifier(password: string): Promise<LocalPasswordVerifier> {
    const config = PASSWORD_VERIFIER_CONFIGS[NodePasswordCrypto.CURRENT_VERIFIER_VERSION]!;
    const salt = randomBytes(16);
    const verifier = await derive(password, salt, config.iterations, config.keyLength);
    return {
      version: NodePasswordCrypto.CURRENT_VERIFIER_VERSION,
      salt: salt.toString('base64'),
      verifier: verifier.toString('base64'),
    };
  }

  async verifyPassword(password: string, stored: LocalPasswordVerifier | null): Promise<boolean> {
    const config = stored ? PASSWORD_VERIFIER_CONFIGS[stored.version] : undefined;
    if (!stored || !config) {
      const candidate = await derive(password, DUMMY_SALT, PASSWORD_VERIFIER_CONFIGS[NodePasswordCrypto.CURRENT_VERIFIER_VERSION]!.iterations, DUMMY_VERIFIER.length);
      timingSafeEqual(candidate, DUMMY_VERIFIER);
      return false;
    }

    const salt = decodeSalt(stored.salt);
    const expected = decodeVerifier(stored.verifier, config.keyLength);
    const candidate = await derive(
      password,
      salt ?? DUMMY_SALT,
      config.iterations,
      config.keyLength,
    );
    const constantTimeTarget = expected ?? Buffer.alloc(config.keyLength);
    const matches = timingSafeEqual(candidate, constantTimeTarget);
    return salt !== null && expected !== null && matches;
  }

  createSessionToken(): string {
    return randomBytes(32).toString('base64url');
  }

  digestSessionToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }

  createId(): string {
    return randomUUID();
  }

  createRecoveryCode(): string {
    // 256 is an exact multiple of 32, so byte % 32 is uniform.
    const bytes = randomBytes(8);
    let code = '';
    for (const byte of bytes) code += RECOVERY_ALPHABET[byte % 32];
    return code;
  }
}
