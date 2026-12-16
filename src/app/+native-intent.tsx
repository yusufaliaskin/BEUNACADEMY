import { extractAuthCallbackParams, validateAuthRedirectUrl } from '@/services/auth/pkce';

/**
 * Maps an incoming system URL to the public Expo `/callback` route.
 *
 * Incoming links are untrusted: only validated auth callback URLs are rewritten,
 * only allowlisted auth params are forwarded, and nothing (code/token/full URL) is
 * ever logged here. Non-auth URLs are returned unchanged so other deep links keep
 * their existing routing.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const callback = validateAuthRedirectUrl(path);
  if (!callback.ok) return path;
  const params = extractAuthCallbackParams(callback.data);
  if (!params) return '/callback';
  const query = params.toString();
  return query ? `/callback?${query}` : '/callback';
}
