import { AppError, err, ok, type Result } from '@/contracts/errors';

const SAFE_ROUTE_PATTERNS: readonly RegExp[] = [
  /^\/\(tabs\)\/(home|explore|my-learning|saved|search)$/,
  /^\/course\/[A-Za-z0-9_-]{1,120}$/,
  /^\/(notifications|settings\/calendar|profile)$/,
];

/**
 * Validates notification `screen_route` against a strict internal route allowlist.
 * Blocks `javascript:`, external URLs, `//`, `/\`, and `..` path traversal.
 */
export function validateNotificationRoute(route: string | null): Result<string | null> {
  if (route === null) return ok(null);
  const trimmed = route.trim();
  if (!trimmed) return ok(null);

  if (
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    trimmed.startsWith('//') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  ) {
    return err(
      new AppError({
        code: 'FORBIDDEN',
        messageKey: 'notifications.unsafeRoute',
        safeMessage: 'Güvenlik nedeniyle bildirim yönlendirmesi engellendi.',
        causeCode: 'UNSAFE_NOTIFICATION_ROUTE',
      }),
    );
  }

  const canonical = trimmed.replace(/^\/courses\//, '/course/');
  const allowed = SAFE_ROUTE_PATTERNS.some((pattern) => pattern.test(canonical));
  if (!allowed) {
    return err(
      new AppError({
        code: 'VALIDATION',
        messageKey: 'notifications.unknownRoute',
        safeMessage: 'Bilinmeyen uygulama rotası.',
        causeCode: 'UNKNOWN_NOTIFICATION_ROUTE',
      }),
    );
  }

  return ok(canonical);
}
