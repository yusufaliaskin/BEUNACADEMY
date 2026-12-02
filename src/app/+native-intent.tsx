import { validateAuthRedirectUrl } from '@/services/auth/pkce';

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const callback = validateAuthRedirectUrl(path);
  if (!callback.ok) return path;
  return `/callback${new URL(callback.data).search}`;
}
