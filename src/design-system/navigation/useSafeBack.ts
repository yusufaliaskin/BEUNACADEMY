import { useCallback } from 'react';
import { useRouter, type Href } from 'expo-router';
import { safeBack } from './safeBack';

/**
 * Back control that never dead-ends.
 *
 * Hook form of {@link safeBack}; use it when a back affordance needs a stable
 * callback (a `Header` `onBack` prop, a memoised child). Where the component
 * already holds its own router, `safeBack(router, fallback)` inline is equally
 * correct and avoids a second declaration.
 */
export function useSafeBack(fallback: Href = '/') {
  const router = useRouter();
  return useCallback(() => safeBack(router, fallback), [fallback, router]);
}
