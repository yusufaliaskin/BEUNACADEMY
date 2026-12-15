import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';
import { AppState, Linking, Platform } from 'react-native';
import { QueryClient } from '@tanstack/react-query';
import {
  ensureNotificationChannels,
  getPermissionSnapshot,
  NOTIFICATION_CHANNELS,
  openAppSettings,
  requestAppPermission,
} from '@/services/device/permissions';
import {
  __resetPushRegistrationStateForTests,
  configurePushNotifications,
  revokePushRegistration,
  syncPushRegistration,
} from '@/services/device/pushRegistration';
import { clearWidgetsForSignedOut, syncWidgetSnapshot } from '@/services/device/widgetSync';
import { getStudyProgress } from '@/features/learning/data/studySessionRepository';
import { PushNotificationBridge } from '@/providers/PushNotificationBridge';
import type { AppServices } from '@/services/integration/appServices';

const mockGetPermissionsAsync = jest.fn();
const mockRequestPermissionsAsync = jest.fn();
const mockSetNotificationChannelAsync = jest.fn();
const mockGetExpoPushTokenAsync = jest.fn();
const mockSetNotificationHandler = jest.fn();
const mockAddNotificationResponseReceivedListener = jest.fn();
const mockGetLastNotificationResponseAsync = jest.fn();
const mockClearLastNotificationResponseAsync = jest.fn();
const mockAddPushTokenListener = jest.fn();

jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
  getPermissionsAsync: (...args: unknown[]) => mockGetPermissionsAsync(...args),
  requestPermissionsAsync: (...args: unknown[]) => mockRequestPermissionsAsync(...args),
  setNotificationChannelAsync: (...args: unknown[]) => mockSetNotificationChannelAsync(...args),
  getExpoPushTokenAsync: (...args: unknown[]) => mockGetExpoPushTokenAsync(...args),
  setNotificationHandler: (...args: unknown[]) => mockSetNotificationHandler(...args),
  addNotificationResponseReceivedListener: (...args: unknown[]) =>
    mockAddNotificationResponseReceivedListener(...args),
  getLastNotificationResponseAsync: (...args: unknown[]) => mockGetLastNotificationResponseAsync(...args),
  clearLastNotificationResponseAsync: (...args: unknown[]) => mockClearLastNotificationResponseAsync(...args),
  addPushTokenListener: (...args: unknown[]) => mockAddPushTokenListener(...args),
}));

const mockGetMediaLibraryPermissionsAsync = jest.fn();
const mockRequestMediaLibraryPermissionsAsync = jest.fn();
jest.mock('expo-image-picker', () => ({
  getMediaLibraryPermissionsAsync: (...args: unknown[]) => mockGetMediaLibraryPermissionsAsync(...args),
  requestMediaLibraryPermissionsAsync: (...args: unknown[]) => mockRequestMediaLibraryPermissionsAsync(...args),
}));

const mockSecureStoreMap = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecureStoreMap.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureStoreMap.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureStoreMap.delete(key);
  }),
}));

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => '11111111-2222-3333-4444-555555555555'),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: {
      version: '0.1.2',
      extra: {
        eas: { projectId: 'test-eas-project-id' },
      },
    },
  },
}));

const mockPublishWidgetSnapshot = jest.fn((_snapshot: unknown) => true);
jest.mock('@/features/learning/data/studySessionRepository', () => ({ getStudyProgress: jest.fn() }));
const mockClearWidgetSnapshot = jest.fn();
const mockWidgetsAvailable = jest.fn(() => true);
jest.mock('../../modules/beun-widgets/src', () => ({
  widgetsAvailable: () => mockWidgetsAvailable(),
  publishWidgetSnapshot: (snapshot: unknown) => mockPublishWidgetSnapshot(snapshot),
  clearWidgetSnapshot: () => mockClearWidgetSnapshot(),
  requestWidgetPin: jest.fn(() => true),
}));

const mockRouterPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockRouterPush }),
}));

const mockServicesRef: { current: AppServices | null } = { current: null };
jest.mock('@/providers/AppServicesProvider', () => ({
  useOptionalAppServices: () => mockServicesRef.current,
}));

const mockAuthGateRef: {
  current: { status: string; session: { user: { id: string } } | null };
} = {
  current: { status: 'authenticated', session: { user: { id: 'user-1' } } },
};
jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => mockAuthGateRef.current,
}));

describe('permissions lifecycle hardening', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
  });

  it('never re-prompts when notifications permission is already GRANTED', async () => {
    mockGetPermissionsAsync.mockResolvedValue({ status: 'granted', granted: true, canAskAgain: true });

    const result = await requestAppPermission('notifications');

    expect(result.state).toBe('GRANTED');
    expect(mockRequestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('never re-prompts when permission is BLOCKED (canAskAgain=false)', async () => {
    mockGetPermissionsAsync.mockResolvedValue({ status: 'denied', granted: false, canAskAgain: false });

    const result = await requestAppPermission('notifications');

    expect(result.state).toBe('BLOCKED');
    expect(result.canAskAgain).toBe(false);
    expect(mockRequestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('detects revocation when permission changes from GRANTED to BLOCKED in system settings', async () => {
    mockGetPermissionsAsync
      .mockResolvedValueOnce({ status: 'granted', granted: true, canAskAgain: true })
      .mockResolvedValueOnce({ status: 'denied', granted: false, canAskAgain: false });

    const first = await getPermissionSnapshot('notifications');
    const second = await getPermissionSnapshot('notifications');

    expect(first.state).toBe('GRANTED');
    expect(second.state).toBe('BLOCKED');
  });

  it('opens app settings cleanly without throwing', async () => {
    const spy = jest.spyOn(Linking, 'openSettings').mockResolvedValueOnce();
    await openAppSettings();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('defines all 5 product Android notification channels', async () => {
    expect(NOTIFICATION_CHANNELS.map((c) => c.id)).toEqual([
      'announcements',
      'course-updates',
      'study-reminders',
      'support',
      'account-security',
    ]);
    await ensureNotificationChannels();
    expect(mockSetNotificationChannelAsync).toHaveBeenCalledTimes(5);
  });
});

describe('push registration lifecycle and token management', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSecureStoreMap.clear();
    __resetPushRegistrationStateForTests();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    mockGetPermissionsAsync.mockResolvedValue({ status: 'granted', granted: true, canAskAgain: true });
    mockSetNotificationChannelAsync.mockResolvedValue(undefined);
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
  });

  function makeMockServices() {
    const registerPushToken = jest.fn(async () => undefined);
    const unregisterDeviceToken = jest.fn(async () => ({ ok: true as const, data: undefined }));
    return {
      registerPushToken,
      notifications: {
        unregisterDeviceToken,
      },
    } as unknown as AppServices & {
      registerPushToken: jest.Mock;
      notifications: { unregisterDeviceToken: jest.Mock };
    };
  }

  it('deduplicates unchanged token registrations and re-registers when token rotates', async () => {
    const services = makeMockServices();
    mockGetExpoPushTokenAsync
      .mockResolvedValueOnce({ data: 'ExponentPushToken[token-aaa-12345]' })
      .mockResolvedValueOnce({ data: 'ExponentPushToken[token-aaa-12345]' })
      .mockResolvedValueOnce({ data: 'ExponentPushToken[token-bbb-67890]' });

    expect(await syncPushRegistration(services)).toBe('registered');
    expect(await syncPushRegistration(services)).toBe('registered');
    expect(services.registerPushToken).toHaveBeenCalledTimes(1);

    expect(await syncPushRegistration(services)).toBe('registered');
    expect(services.registerPushToken).toHaveBeenCalledTimes(2);
    expect(services.registerPushToken).toHaveBeenLastCalledWith(
      expect.objectContaining({
        token: 'ExponentPushToken[token-bbb-67890]',
        platform: 'android',
        provider: 'expo',
      }),
    );
  });

  it('rejects invalid short push tokens without calling registerPushToken', async () => {
    const services = makeMockServices();
    mockGetExpoPushTokenAsync.mockResolvedValueOnce({ data: 'short' });

    const status = await syncPushRegistration(services);

    expect(status).toBe('failed');
    expect(services.registerPushToken).not.toHaveBeenCalled();
  });

  it('revokes previously registered device token when OS notification permission is revoked', async () => {
    const services = makeMockServices();
    mockGetExpoPushTokenAsync.mockResolvedValueOnce({ data: 'ExponentPushToken[token-valid-12345]' });

    expect(await syncPushRegistration(services)).toBe('registered');

    mockGetPermissionsAsync.mockResolvedValueOnce({ status: 'denied', granted: false, canAskAgain: false });
    expect(await syncPushRegistration(services)).toBe('permission_required');
    expect(services.notifications.unregisterDeviceToken).toHaveBeenCalledWith(
      '11111111-2222-3333-4444-555555555555',
    );
  });

  it('revokePushRegistration calls revoke_push_device RPC and resets cached token for next sign-in', async () => {
    const services = makeMockServices();
    mockGetExpoPushTokenAsync.mockResolvedValue({ data: 'ExponentPushToken[token-valid-12345]' });

    expect(await syncPushRegistration(services)).toBe('registered');
    expect(services.registerPushToken).toHaveBeenCalledTimes(1);

    const rpc = jest.fn(async () => ({ error: null }));
    await revokePushRegistration({ rpc } as unknown as Parameters<typeof revokePushRegistration>[0]);
    expect(rpc).toHaveBeenCalledWith('revoke_push_device', {
      p_installation_id: '11111111-2222-3333-4444-555555555555',
    });

    // Next sign-in must re-register the token even if the device token string is unchanged
    expect(await syncPushRegistration(services)).toBe('registered');
    expect(services.registerPushToken).toHaveBeenCalledTimes(2);
  });

  it('re-registers the push token when active accountId changes even without prior revokePushRegistration', async () => {
    let activeAccountId = 'user-a';
    const services = {
      ...makeMockServices(),
      accountScope: {
        getAccountId: () => activeAccountId,
      },
    } as unknown as AppServices & { registerPushToken: jest.Mock };
    mockGetExpoPushTokenAsync.mockResolvedValue({ data: 'ExponentPushToken[token-shared-12345]' });

    expect(await syncPushRegistration(services)).toBe('registered');
    expect(await syncPushRegistration(services)).toBe('registered');
    expect(services.registerPushToken).toHaveBeenCalledTimes(1);

    activeAccountId = 'user-b';
    expect(await syncPushRegistration(services)).toBe('registered');
    expect(services.registerPushToken).toHaveBeenCalledTimes(2);
  });

  it('ignores a token response originally requested under a previous account', async () => {
    let activeAccountId = 'user-a';
    const services = {
      ...makeMockServices(),
      accountScope: { getAccountId: () => activeAccountId },
    } as unknown as AppServices & { registerPushToken: jest.Mock };
    let finish!: (value: { data: string }) => void;
    mockGetExpoPushTokenAsync.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));

    const pending = syncPushRegistration(services);
    await waitFor(() => expect(finish).toBeDefined());
    activeAccountId = 'user-b';
    finish({ data: 'ExponentPushToken[old-account-token]' });

    expect(await pending).toBe('failed');
    expect(services.registerPushToken).not.toHaveBeenCalled();
  });

  it('configurePushNotifications extracts both href and screen_route payloads', async () => {
    const received: (string | null)[] = [];
    let listener: ((response: unknown) => void) | undefined;
    mockAddNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });
    mockGetLastNotificationResponseAsync.mockResolvedValueOnce(null);

    const dispose = await configurePushNotifications(({ href }) => received.push(href));
    listener?.({ notification: { request: { content: { data: { href: '/course/abc' } } } } });
    listener?.({ notification: { request: { content: { data: { screen_route: '/notifications' } } } } });
    dispose();

    expect(received).toEqual(['/course/abc', '/notifications']);
  });

  it('routes a startup notification once if the listener sees it before the last response loads', async () => {
    const received: (string | null)[] = [];
    let listener: ((response: unknown) => void) | undefined;
    let finishLast!: (response: unknown) => void;
    mockAddNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });
    mockGetLastNotificationResponseAsync.mockImplementationOnce(() => new Promise((resolve) => { finishLast = resolve; }));
    const notification = { actionIdentifier: 'default', notification: { request: { identifier: 'same-notification', content: { data: { href: '/notifications' } } } } };
    const pending = configurePushNotifications(({ href }) => received.push(href));
    await waitFor(() => expect(finishLast).toBeDefined());
    listener?.(notification);
    finishLast(notification);
    const dispose = await pending;
    expect(received).toEqual(['/notifications']);
    listener?.(notification);
    expect(received).toEqual(['/notifications', '/notifications']);
    dispose();
  });
});

describe('PushNotificationBridge deep-link allowlist and AppState resume sync', () => {
  const originalOs = Platform.OS;
  let consoleErrorSpy: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleErrorSpy = jest.spyOn(console, 'error');
    mockSecureStoreMap.clear();
    __resetPushRegistrationStateForTests();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    mockGetPermissionsAsync.mockResolvedValue({ status: 'granted', granted: true, canAskAgain: true });
    mockGetExpoPushTokenAsync.mockResolvedValue({ data: 'ExponentPushToken[bridge-token-123]' });
    mockGetLastNotificationResponseAsync.mockResolvedValue(null);
    mockAuthGateRef.current = { status: 'authenticated', session: { user: { id: 'user-1' } } };
  });

  afterEach(async () => {
    await Promise.resolve();
    const actWarnings = consoleErrorSpy.mock.calls
      .map((args: unknown[]) => args.map(String).join(' '))
      .filter((msg: string) => msg.includes('act('));
    consoleErrorSpy.mockRestore();
    expect(actWarnings).toEqual([]);
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
  });

  it('rejects unsafe notification deep links and routes only allowlisted internal paths', async () => {
    let listener: ((response: unknown) => void) | undefined;
    mockAddNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });
    const services = {
      registerPushToken: jest.fn(async () => undefined),
      notifications: { unregisterDeviceToken: jest.fn(async () => ({ ok: true, data: undefined })) },
    } as unknown as AppServices;
    mockServicesRef.current = services;

    await render(<PushNotificationBridge />);
    await waitFor(() => {
      expect(mockAddNotificationResponseReceivedListener).toHaveBeenCalledTimes(1);
    });

    listener?.({ notification: { request: { content: { data: { href: 'javascript:alert(1)' } } } } });
    listener?.({ notification: { request: { content: { data: { href: 'https://evil.example/phish' } } } } });
    listener?.({ notification: { request: { content: { data: { href: '//evil.example' } } } } });
    listener?.({ notification: { request: { content: { data: { href: '/../secret' } } } } });
    expect(mockRouterPush).not.toHaveBeenCalled();

    listener?.({ notification: { request: { content: { data: { href: '/course/beun-101' } } } } });
    expect(mockRouterPush).toHaveBeenCalledWith('/course/beun-101');
  });

  it('re-checks push registration when app resumes to active state', async () => {
    let appStateHandler: ((state: string) => void) | undefined;
    const addListenerSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, cb) => {
      appStateHandler = cb as (state: string) => void;
      return { remove: jest.fn() };
    });
    mockAddNotificationResponseReceivedListener.mockReturnValue({ remove: jest.fn() });

    const services = {
      registerPushToken: jest.fn(async () => undefined),
      notifications: { unregisterDeviceToken: jest.fn(async () => ({ ok: true, data: undefined })) },
    } as unknown as AppServices;
    mockServicesRef.current = services;

    mockGetPermissionsAsync
      .mockResolvedValueOnce({ status: 'denied', granted: false, canAskAgain: true })
      .mockResolvedValueOnce({ status: 'granted', granted: true, canAskAgain: true });

    await render(<PushNotificationBridge />);
    await waitFor(() => {
      expect(mockGetPermissionsAsync).toHaveBeenCalledTimes(1);
    });
    expect(services.registerPushToken).not.toHaveBeenCalled();

    await act(async () => {
      appStateHandler?.('active');
    });
    await waitFor(() => {
      expect(services.registerPushToken).toHaveBeenCalledTimes(1);
    });
    addListenerSpy.mockRestore();
  });
});

describe('widgetSync signed-out isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWidgetsAvailable.mockReturnValue(true);
  });

  it('clears widget snapshot when accountId is null or clearWidgetsForSignedOut is called', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false, gcTime: 0 },
      },
    });
    await syncWidgetSnapshot(queryClient, null);
    expect(mockClearWidgetSnapshot).toHaveBeenCalledTimes(1);
    expect(mockPublishWidgetSnapshot).not.toHaveBeenCalled();

    clearWidgetsForSignedOut();
    expect(mockClearWidgetSnapshot).toHaveBeenCalledTimes(2);
  });

  it('publishes clean signed-in empty state with zeroed metrics when account has no cached courses', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false, gcTime: 0 },
      },
    });
    await syncWidgetSnapshot(queryClient, 'user-new');
    expect(mockPublishWidgetSnapshot).toHaveBeenCalledWith({
      authed: true,
      courseId: null,
      courseTitle: null,
      lessonId: null,
      lessonTitle: null,
      progressPercent: 0,
      activeCourses: 0,
      completedLessons: 0,
      dailyGoalMinutes: 0,
      todayMinutes: 0,
    });
  });

  it('does not restore a private widget snapshot when the pending study request finishes after sign-out', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false, gcTime: 0 },
      },
    });
    queryClient.setQueryData(['account', 'user-old', 'learner-courses', false, false], {
      pages: [{ items: [{
        course: { id: 'private-course', title: 'Private course' },
        progress: { percent: 20, completedLessons: 1 },
      }] }],
      pageParams: [0],
    });
    let finishStudy!: (result: Awaited<ReturnType<typeof getStudyProgress>>) => void;
    jest.mocked(getStudyProgress).mockImplementationOnce(() => new Promise((resolve) => { finishStudy = resolve; }));

    const pending = syncWidgetSnapshot(queryClient, 'user-old');
    clearWidgetsForSignedOut();
    finishStudy({ dailyGoalMinutes: 5, todayMinutes: 1 } as Awaited<ReturnType<typeof getStudyProgress>>);
    await pending.finally(() => queryClient.clear());

    expect(mockClearWidgetSnapshot).toHaveBeenCalled();
    expect(mockPublishWidgetSnapshot).not.toHaveBeenCalled();
  });
});
