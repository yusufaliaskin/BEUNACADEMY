import type { UserRole } from '@/contracts/models';

const FIRST_NAME_MAX = 60;
const LAST_NAME_MAX = 60;
const EMAIL_MAX = 254;

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u;

export interface PersonNameInput {
  readonly firstName: string;
  readonly lastName: string;
}

export type PersonNameErrors = Partial<Record<'firstName' | 'lastName', string>>;

function normalizeName(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ');
}

function nameError(value: string, label: string, max: number): string | null {
  if (!value) return `${label} zorunludur.`;
  if (value.length > max) return `${label} en fazla ${max} karakter olabilir.`;
  if (CONTROL_CHARS.test(value)) return `${label} geçersiz karakter içeriyor.`;
  if (!NAME_PATTERN.test(value)) return `${label} yalnızca harf, boşluk ve kesme işareti içerebilir.`;
  return null;
}

/** Unicode/Turkish-safe person name validation shared by register, profile and instructor forms. */
export function validatePersonName(input: PersonNameInput): {
  ok: boolean;
  firstName: string;
  lastName: string;
  errors: PersonNameErrors;
} {
  const firstName = normalizeName(input.firstName);
  const lastName = normalizeName(input.lastName);
  const errors: PersonNameErrors = {};
  const firstError = nameError(firstName, 'Ad', FIRST_NAME_MAX);
  const lastError = nameError(lastName, 'Soyad', LAST_NAME_MAX);
  if (firstError) errors.firstName = firstError;
  if (lastError) errors.lastName = lastError;
  return { ok: !firstError && !lastError, firstName, lastName, errors };
}

export function isValidEmail(value: string): boolean {
  const email = value.trim().toLowerCase();
  return email.length > 3 && email.length <= EMAIL_MAX && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function deriveDisplayName(firstName: string, lastName: string): string {
  return `${firstName} ${lastName}`.trim();
}

/** Recognizes explicitly assigned elevated roles and treats legacy values as learner accounts. */
export function normalizeRole(raw: string | null | undefined): UserRole {
  switch (raw) {
    case 'admin':
      return 'admin';
    case 'instructor':
      return 'instructor';
    default:
      return 'user';
  }
}

export const DELETE_ACCOUNT_CONFIRMATION_PHRASE = 'HESABIMI SIL';

/**
 * Normalizes Turkish dotted/dotless I and surrounding whitespace so both
 * "HESABIMI SIL" and "HESABIMI SİL" are accepted consistently across mobile and web.
 */
export function normalizeDeletionConfirmation(raw: string): string {
  return raw.trim().replace(/[İı]/g, 'I').toUpperCase();
}

export function isDeletionConfirmationValid(raw: string): boolean {
  return normalizeDeletionConfirmation(raw) === DELETE_ACCOUNT_CONFIRMATION_PHRASE;
}
