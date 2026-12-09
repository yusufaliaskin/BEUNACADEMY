import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import {
  consumePendingProtectedPath,
  rememberPendingProtectedPath,
} from '@/providers/AuthSceneBoundary';
import { validateNotificationRoute } from '@/features/notifications/domain/routeAllowlist';
import { configurePushNotifications, observePushTokenRotation, syncPushRegistration } from '@/services/device/pushRegistration';

/**
 * Owns notification presentation, tap routing and silent device-token sync.
 * It never prompts for permission; permission is requested from the capability UI.
 */
export function PushNotificationBridge() {
  const services = useOptionalAppServices();
  const { status, session } = useAuthGate();
  const router = useRouter();
  const statusRef = useRef(status);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    if (!services) return undefined;
    let disposed = false;
    let cleanup: (() => void) | undefined;

    void configurePushNotifications(({ href }) => {
      if (!href) return;
      const safe = validateNotificationRoute(href);
      if (!safe.ok || !safe.data) return;
      if (statusRef.current === 'authenticated') {
        router.push(safe.data as Href);
      } else {
        // Still restoring or signed out: the route is replayed after authentication
        // or consumed by the login screen.
        rememberPendingProtectedPath(safe.data);
      }
    }).then((dispose) => {
      if (disposed) dispose();
      else cleanup = dispose;
    });

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [router, services]);

  useEffect(() => {
    if (status !== 'authenticated') return;
    const pending = consumePendingProtectedPath();
    if (pending) router.push(pending as Href);
  }, [router, status]);

  const accountId = session?.user.id ?? null;
  useEffect(() => {
    if (!services || !accountId || status !== 'authenticated') return undefined;
    const sync = () => { void syncPushRegistration(services); };
    sync();
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        sync();
      }
    });
    const stopRotations = observePushTokenRotation(sync);
    return () => {
      subscription.remove();
      stopRotations();
    };
  }, [accountId, services, status]);

  return null;
}
