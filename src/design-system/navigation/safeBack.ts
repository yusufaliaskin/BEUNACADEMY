import type { Href } from 'expo-router';

/**
 * The minimal router surface `safeBack` needs. Structural so a real
 * `expo-router` router satisfies it without importing the concrete type.
 */
export interface BackCapableRouter {
  back: () => void;
  replace: (href: Href) => void;
  canGoBack?: () => boolean;
}

/**
 * Pop the navigation history, or fall back to `fallback` when there is none.
 *
 * A screen opened straight from a browser URL, a push notification, an e-mail
 * link or a share sheet starts with no history, so a bare `router.back()` is a
 * silent no-op there (only a development-only GO_BACK warning) and the back
 * affordance becomes a dead control. Expo Web makes every `src/app/**` route
 * URL-openable and native deep links can target any of them, so this is the
 * only safe way to perform a back action. Single source of the invariant:
 * call sites must not re-implement the `canGoBack()` check.
 */
export function safeBack(router: BackCapableRouter, fallback: Href = '/') {
  if (typeof router.canGoBack === 'function' && router.canGoBack()) {
    router.back();
    return;
  }
  router.replace(fallback);
}
