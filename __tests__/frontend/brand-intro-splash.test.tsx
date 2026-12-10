import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as RN from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import * as SplashScreen from 'expo-splash-screen';
import * as AuthGateCtx from '@/providers/AuthGateContext';
import * as ThemeProv from '@/providers/ThemeProvider';
import * as MotionCfg from '@/design-system/motion/useMotionConfig';
import * as AppServicesProv from '@/providers/AppServicesProvider';
import * as Reanimated from 'react-native-reanimated';

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn().mockResolvedValue(true),
  hideAsync: jest.fn().mockResolvedValue(true),
}));

jest.mock('expo-router', () => ({
  Stack: Object.assign(
    ({ children }: { children?: React.ReactNode }) => <>{children ?? null}</>,
    { Screen: () => null },
  ),
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  }),
}));

jest.mock('@/providers/PushNotificationBridge', () => ({
  PushNotificationBridge: () => null,
}));

jest.mock('expo-status-bar', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    StatusBar: ({ style }: { style?: string }) =>
      ReactActual.createElement('StatusBarMock', { testID: 'expo-status-bar', style }),
  };
});

function setupSharedIsolatedMocks() {
  jest.doMock('react', () => React);
  jest.doMock('react-native', () => RN);
  jest.doMock('react-native-reanimated', () => Reanimated);
  jest.doMock('expo-splash-screen', () => SplashScreen);
  jest.doMock('@/providers/AuthGateContext', () => AuthGateCtx);
  jest.doMock('@/providers/ThemeProvider', () => ThemeProv);
  jest.doMock('@/providers/AppServicesProvider', () => AppServicesProv);
  jest.doMock('@/design-system/motion/useMotionConfig', () => MotionCfg);
}

function loadIsolatedBrandIntro() {
  let BrandIntro!: typeof import('@/components/BrandIntro').BrandIntro;
  jest.isolateModules(() => {
    setupSharedIsolatedMocks();
    ({ BrandIntro } = jest.requireActual<typeof import('@/components/BrandIntro')>('@/components/BrandIntro'));
  });
  return BrandIntro;
}

function loadIsolatedRootAndIndex() {
  let BrandIntro!: typeof import('@/components/BrandIntro').BrandIntro;
  let RootLayout!: typeof import('@/app/_layout').default;
  let IndexScreen!: typeof import('@/app/index').default;
  jest.isolateModules(() => {
    setupSharedIsolatedMocks();
    ({ BrandIntro } = jest.requireActual<typeof import('@/components/BrandIntro')>('@/components/BrandIntro'));
    RootLayout = jest.requireActual<typeof import('@/app/_layout')>('@/app/_layout').default;
    IndexScreen = jest.requireActual<typeof import('@/app/index')>('@/app/index').default;
  });
  return { BrandIntro, RootLayout, IndexScreen };
}

describe('BrandIntro, SplashScreen, and StatusBar coordination', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('dismisses BrandIntro when backgrounded before authReady and resumed past MAX_VISIBLE_MS', async () => {
    const BrandIntro = loadIsolatedBrandIntro();

    const listeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener);
      return { remove: jest.fn() };
    });

    let nowMs = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => nowMs);

    const view = await render(
      <ThemeProv.ThemeProvider initialPreference="light">
        <AuthGateCtx.AuthGateProvider initialStatus="loading">
          <BrandIntro />
        </AuthGateCtx.AuthGateProvider>
      </ThemeProv.ThemeProvider>,
    );

    expect(screen.getByTestId('brand-intro')).toBeTruthy();
    expect(listeners).toHaveLength(1);

    // Simulate app going to background before authReady resolves; JS timers do not fire.
    await act(async () => {
      listeners.forEach((listener) => listener('background'));
    });

    // Wall-clock advances past MAX_VISIBLE_MS (2500ms) while JS timers remain paused.
    nowMs += 3000;

    await act(async () => {
      listeners.forEach((listener) => listener('active'));
    });

    expect(screen.queryByTestId('brand-intro')).toBeNull();
    await view.unmount();
  }, 15000);

  it('starts fade-out when resumed with authReady=true before MAX_VISIBLE_MS', async () => {
    const BrandIntro = loadIsolatedBrandIntro();

    const listeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener);
      return { remove: jest.fn() };
    });

    let nowMs = 2_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => nowMs);

    const onDismiss = jest.fn();
    const view = await render(
      <ThemeProv.ThemeProvider initialPreference="light">
        <AuthGateCtx.AuthGateProvider initialStatus="authenticated">
          <BrandIntro onDismiss={onDismiss} />
        </AuthGateCtx.AuthGateProvider>
      </ThemeProv.ThemeProvider>,
    );

    expect(screen.getByTestId('brand-intro')).toBeTruthy();
    await act(async () => {
      listeners.forEach((listener) => listener('background'));
    });
    nowMs += 200;
    await act(async () => {
      listeners.forEach((listener) => listener('active'));
    });

    expect(screen.getByTestId('brand-intro').props.pointerEvents).toBe('none');
    expect(onDismiss).toHaveBeenCalledTimes(1);
    await view.unmount();
  }, 15000);

  it('owns SplashScreen.hideAsync solely in _layout.tsx (idempotent) and mounts a single StatusBar', async () => {
    jest.useFakeTimers();
    const { BrandIntro, RootLayout, IndexScreen } = loadIsolatedRootAndIndex();

    // BrandIntro alone must NOT call SplashScreen.hideAsync or mount a duplicate StatusBar.
    const introRender = await render(
      <ThemeProv.ThemeProvider initialPreference="light">
        <AuthGateCtx.AuthGateProvider initialStatus="loading">
          <BrandIntro />
        </AuthGateCtx.AuthGateProvider>
      </ThemeProv.ThemeProvider>,
    );

    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
    expect(screen.queryAllByTestId('expo-status-bar')).toHaveLength(0);
    await introRender.unmount();

    // IndexScreen must NOT mount a duplicate StatusBar either.
    const indexRender = await render(
      <ThemeProv.ThemeProvider initialPreference="light">
        <AuthGateCtx.AuthGateProvider initialStatus="loading">
          <IndexScreen />
        </AuthGateCtx.AuthGateProvider>
      </ThemeProv.ThemeProvider>,
    );
    expect(screen.queryAllByTestId('expo-status-bar')).toHaveLength(0);
    await indexRender.unmount();

    // RootLayout owns SplashScreen.hideAsync (called once when theme ready) and renders one StatusBar.
    jest.clearAllMocks();
    const rootRender = await render(<RootLayout />);

    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByTestId('expo-status-bar')).toHaveLength(1);

    // Advancing past the 3000ms watchdog must NOT trigger a duplicate hideAsync call.
    await act(async () => {
      jest.advanceTimersByTime(3500);
    });
    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
    await rootRender.unmount();
  }, 20000);
});
