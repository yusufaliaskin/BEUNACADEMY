import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { Dimensions, Keyboard, Platform, Text as RNText, View } from 'react-native';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { RootProviders } from '@/providers/RootProviders';
import { useTheme } from '@/providers/ThemeProvider';

import {
  AnimatedPresence,
  MOTION_FAMILIES,
  MOTION_PRESETS,
  MOTION_PRESET_NAMES,
  useAccordionMotion,
  useContentRevealMotion,
  useInterruptibleSpring,
  useMotionConfig,
  usePressMotion,
  useProgressMotion,
} from '@/design-system/motion';
import { isNativeGlassAvailable as isWebNativeGlassAvailable } from '../../modules/beun-liquid-glass/src/nativeBridge.web';
import {
  BEUN_TABS,
  FloatingCapsuleTabBar,
  GlassSurface,
  getTabDisplayLabel,
  useTabBarInset,
} from '@/design-system/navigation';
import { BeunTabBar as IosBeunTabBar } from '@/design-system/navigation/BeunTabBar.ios';
import {
  BeunLiquidGlassView,
  isNativeGlassAvailable,
} from '../../modules/beun-liquid-glass/src';
import TabsLayout from '@/app/(tabs)/_layout';
import HomeTabScreen from '@/app/(tabs)/home';
import ExploreTabScreen from '@/app/(tabs)/explore';
import MyLearningTabScreen from '@/app/(tabs)/my-learning';
import SavedTabScreen from '@/app/(tabs)/saved';
import SearchTabScreen from '@/app/(tabs)/search';
import GlassLabScreen from '@/app/dev/glass-lab';

jest.mock('expo-router', () => {
  const MockView = jest.requireActual<typeof import('react-native')>('react-native').View;
  return {
    Link: ({ children }: { children: React.ReactNode }) => children,
    Tabs: Object.assign(
      ({ children }: { children?: React.ReactNode }) => (
        <MockView testID="expo-router-js-tabs">{children}</MockView>
      ),
      { Screen: () => null },
    ),
    Stack: {
      Screen: () => null,
    },
    useRouter: () => ({
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
    }),
    usePathname: () => '/home',
    useLocalSearchParams: () => ({}),
  };
});

jest.mock('expo-router/native-tabs', () => {
  const MockView = jest.requireActual<typeof import('react-native')>('react-native').View;
  return {
    NativeTabs: Object.assign(
      ({ children }: { children?: React.ReactNode }) => (
        <MockView testID="expo-router-native-tabs">{children}</MockView>
      ),
      {
        Trigger: Object.assign(
          ({ children }: { children?: React.ReactNode }) => <>{children}</>,
          {
            Label: () => null,
            Icon: () => null,
          },
        ),
      },
    ),
  };
});

const mockCancelAnimation = jest.fn();
jest.mock('react-native-reanimated', () => {
  const actualView = jest.requireActual<typeof import('react-native')>('react-native').View;
  return {
    __esModule: true,
    default: {
      View: actualView,
      createAnimatedComponent: (Comp: React.ComponentType<unknown>) => Comp,
    },
    useSharedValue: (initial: number) => {
      const sv = {
        value: initial,
        get: () => sv.value,
        set: (next: number | ((prev: number) => number)) => {
          sv.value = typeof next === 'function' ? next(sv.value) : next;
        },
        addListener: jest.fn(),
        removeListener: jest.fn(),
        modify: jest.fn(),
      };
      return sv;
    },
    useAnimatedStyle: (updater: () => Record<string, unknown>) => updater(),
    useReducedMotion: () => false,
    withSpring: (toValue: number) => toValue,
    withTiming: (toValue: number) => toValue,
    withRepeat: (animation: number) => animation,
    cancelAnimation: (...args: unknown[]) => mockCancelAnimation(...args),
    FadeIn: { duration: () => ({}) },
    FadeOut: { duration: () => ({}) },
    LinearTransition: { duration: () => ({}) },
    // Mirrors the real reanimated contract used by BottomSheet/Progress:
    // `interpolate(value, inputRange, outputRange, extrapolation?)`.
    interpolate: (
      value: number,
      input: readonly number[],
      output: readonly number[],
    ) => {
      if (value <= input[0]!) return output[0]!;
      const last = input.length - 1;
      if (value >= input[last]!) return output[last]!;
      for (let i = 0; i < last; i += 1) {
        const from = input[i]!;
        const to = input[i + 1]!;
        if (value <= to) {
          const progress = to === from ? 0 : (value - from) / (to - from);
          return output[i]! + progress * (output[i + 1]! - output[i]!);
        }
      }
      return output[last]!;
    },
    Extrapolation: { CLAMP: 'clamp', EXTEND: 'extend', IDENTITY: 'identity' },
    Easing: {
      out: (fn: (t: number) => number) => fn,
      in: (fn: (t: number) => number) => fn,
      bezier: () => (t: number) => t,
      quad: (t: number) => t,
      cubic: (t: number) => t,
      linear: (t: number) => t,
    },
  };
});

jest.mock('react-native-gesture-handler', () => {
  const actualView = jest.requireActual<typeof import('react-native')>('react-native').View;
  const createChainableGesture = () => {
    const chain: Record<string, unknown> = {};
    const self = () => chain;
    chain.onBegin = self;
    chain.onStart = self;
    chain.onUpdate = self;
    chain.onEnd = self;
    chain.onFinalize = self;
    chain.enabled = self;
    return chain;
  };
  return {
    GestureHandlerRootView: actualView,
    GestureDetector: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    Gesture: {
      Pan: createChainableGesture,
      Tap: createChainableGesture,
    },
  };
});

function createMockTabBarProps(activeIndex = 0, navigateToTab = jest.fn()) {
  const routes = BEUN_TABS.map((tab, idx) => ({
    key: `${tab.name}-${idx}`,
    name: tab.name,
  }));

  const descriptors = Object.fromEntries(
    BEUN_TABS.map((tab, idx) => [
      `${tab.name}-${idx}`,
      {
        options: {
          title: tab.label,
          tabBarAccessibilityLabel: tab.accessibilityLabel,
        },
        route: routes[idx],
        navigation: { navigate: navigateToTab },
        render: () => null,
      },
    ]),
  );

  return {
    state: {
      index: activeIndex,
      routes,
      routeNames: BEUN_TABS.map((t) => t.name),
      key: 'tabs-key',
      stale: false as const,
      type: 'tab' as const,
      history: [{ type: 'route' as const, key: routes[activeIndex]!.key }],
    },
    descriptors: descriptors as never,
    emitter: {
      emit: jest.fn(() => ({ defaultPrevented: false })),
    } as never,
    navigateToTab,
    insets: { top: 0, bottom: 16, left: 0, right: 0 },
  };
}

describe('F2 — Native Navigation, Liquid Glass & Motion Motor', () => {
  beforeEach(() => {
    mockCancelAnimation.mockClear();
  });

  describe('1. 5-Tab Turkish Navigation & Accessibility', () => {
    it('defines the exact 5 locked Turkish tabs and compact 320dp label for Kaydedilenler', () => {
      expect(BEUN_TABS.map((t) => t.name)).toEqual([
        'home',
        'explore',
        'my-learning',
        'saved',
        'search',
      ]);
      expect(BEUN_TABS.map((t) => t.label)).toEqual([
        'Ana Sayfa',
        'Keşfet',
        'Öğrenimim',
        'Kaydedilenler',
        'Arama',
      ]);

      const savedTab = BEUN_TABS.find((t) => t.name === 'saved')!;
      expect(getTabDisplayLabel(savedTab, 320)).toBe('Kayıtlı');
      expect(getTabDisplayLabel(savedTab, 390)).toBe('Kayıtlı');
      expect(getTabDisplayLabel(savedTab, 600)).toBe('Kaydedilenler');
    });

    it('renders all 5 tabs with accessibilityRole="tab" and selected state on Android capsule', async () => {
      const props = createMockTabBarProps(2);
      await render(
        <RootProviders>
          <FloatingCapsuleTabBar {...props} />
        </RootProviders>,
      );

      const tabs = screen.getAllByRole('tab');
      expect(tabs).toHaveLength(5);
      expect(tabs[0]?.props.accessibilityState).toEqual({ selected: false });
      expect(tabs[2]?.props.accessibilityState).toEqual({ selected: true });
      expect(screen.getByText('Ana Sayfa')).toBeTruthy();
      expect(screen.getByText('Keşfet')).toBeTruthy();
      expect(screen.getByText('Öğrenimim')).toBeTruthy();
      expect(screen.getByText('Arama')).toBeTruthy();
    });

    it('returns null from iOS BeunTabBar adapter so NativeTabs never renders a duplicate tab bar', async () => {
      const props = createMockTabBarProps(0);
      await render(
        <RootProviders>
          <IosBeunTabBar {...props} />
        </RootProviders>,
      );

      expect(screen.queryByRole('tab')).toBeNull();
      expect(screen.queryByTestId('beun-tab-bar')).toBeNull();
    });

    it('renders compact Kayıtlı label at 320dp viewport and switches TabsLayout per platform', async () => {
      const prevWindow = Dimensions.get('window');
      await act(async () => {
        Dimensions.set({
          window: { width: 320, height: 640, scale: 2, fontScale: 1 },
        });
      });

      try {
        const props = createMockTabBarProps(3);
        await render(
          <RootProviders>
            <FloatingCapsuleTabBar {...props} />
          </RootProviders>,
        );
        expect(screen.getByText('Kayıtlı')).toBeTruthy();
      } finally {
        await act(async () => {
          Dimensions.set({ window: prevWindow });
        });
      }

      const originalOs = Platform.OS;
      try {
        Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
        const { rerender } = await render(
          <RootProviders>
            <TabsLayout />
          </RootProviders>,
        );
        expect(screen.getByTestId('expo-router-native-tabs')).toBeTruthy();
        expect(screen.queryByTestId('expo-router-js-tabs')).toBeNull();

        Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
        await rerender(
          <RootProviders>
            <TabsLayout />
          </RootProviders>,
        );
        expect(screen.getByTestId('expo-router-js-tabs')).toBeTruthy();
        expect(screen.queryByTestId('expo-router-native-tabs')).toBeNull();
      } finally {
        Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
      }
    });

    it('handles rapid consecutive taps by cancelling previous lens spring and letting latest target win', async () => {
      const navigateToTab = jest.fn();
      const props = createMockTabBarProps(0, navigateToTab);

      const { rerender } = await render(
        <RootProviders>
          <FloatingCapsuleTabBar {...props} />
        </RootProviders>,
      );

      const tabs = screen.getAllByRole('tab');
      await fireEvent.press(tabs[1]!);
      await fireEvent.press(tabs[3]!);
      await fireEvent.press(tabs[4]!);

      expect(navigateToTab).toHaveBeenNthCalledWith(1, 'explore-1');
      expect(navigateToTab).toHaveBeenNthCalledWith(2, 'saved-3');
      expect(navigateToTab).toHaveBeenNthCalledWith(3, 'search-4');

      // Router updates active index to last target (4 = search)
      const nextProps = createMockTabBarProps(4, navigateToTab);
      await rerender(
        <RootProviders>
          <FloatingCapsuleTabBar {...nextProps} />
        </RootProviders>,
      );

      expect(mockCancelAnimation).toHaveBeenCalled();
      const updatedTabs = screen.getAllByRole('tab');
      expect(updatedTabs[4]?.props.accessibilityState).toEqual({ selected: true });
      expect(updatedTabs[0]?.props.accessibilityState).toEqual({ selected: false });
    });

    it('keeps the floating tab bar mounted across keyboard transitions', async () => {
      const originalOs = Platform.OS;
      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
      const listeners: Record<string, (() => void)[]> = {};
      const addListenerSpy = jest
        .spyOn(Keyboard, 'addListener')
        .mockImplementation(((event: string, cb: () => void) => {
          listeners[event] = listeners[event] ?? [];
          listeners[event].push(cb);
          return { remove: jest.fn() };
        }) as never);

      try {
        const props = createMockTabBarProps(0);
        await render(
          <RootProviders>
            <FloatingCapsuleTabBar {...props} />
          </RootProviders>,
        );

        expect(screen.getByTestId('beun-tab-bar')).toBeTruthy();

        await act(async () => {
          listeners['keyboardDidShow']?.forEach((cb) => cb());
        });
        // Navigation is architectural: Android adjustResize moves the bar above the
        // keyboard, and a missed keyboardDidHide event can never remove it.
        expect(screen.getByTestId('beun-tab-bar')).toBeTruthy();

        await act(async () => {
          listeners['keyboardDidHide']?.forEach((cb) => cb());
        });
        expect(screen.getByTestId('beun-tab-bar')).toBeTruthy();
      } finally {
        addListenerSpy.mockRestore();
        Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
      }
    });
  });

  describe('2. Liquid Glass Native Adapter & Fallbacks', () => {
    it('reports isNativeGlassAvailable() === false in unlinked/test/web fallback environment', () => {
      expect(isNativeGlassAvailable()).toBe(false);
    });

    it('falls back to opaque surface when reduceTransparency is active or native glass is unavailable', async () => {
      await render(
        <RootProviders>
          <BeunLiquidGlassView
            enabled
            intensity={0.8}
            fallbackColor="#FFFFFF"
            reduceTransparency={false}
          >
            <RNText>Cam Test</RNText>
          </BeunLiquidGlassView>
        </RootProviders>,
      );

      expect(screen.getByTestId('beun-liquid-glass-fallback')).toBeTruthy();
      expect(screen.getByText('Cam Test')).toBeTruthy();
    });

    it('GlassSurface forces opaque fallback when reduceTransparency is enabled in ThemeProvider', async () => {
      function Probe() {
        const { setReduceTransparency } = useTheme();
        React.useEffect(() => {
          setReduceTransparency(true);
        }, [setReduceTransparency]);
        return (
          <GlassSurface enabled testID="probe-surface">
            <View>
              <RNText>Yüzey</RNText>
            </View>
          </GlassSurface>
        );
      }

      await render(
        <RootProviders>
          <Probe />
        </RootProviders>,
      );

      expect(screen.getByTestId('probe-surface')).toBeTruthy();
      expect(screen.getByTestId('beun-liquid-glass-fallback')).toBeTruthy();
    });
  });

  describe('3. Motion Motor & Accessibility', () => {
    it('exposes calibrated durations matching 04_FRONTEND.md', () => {
      expect(MOTION_FAMILIES.press.default).toBeGreaterThanOrEqual(90);
      expect(MOTION_FAMILIES.press.default).toBeLessThanOrEqual(160);
      expect(MOTION_FAMILIES.activeLens.default).toBeGreaterThanOrEqual(400);
      expect(MOTION_FAMILIES.activeLens.default).toBeLessThanOrEqual(550);
    });

    it('cancels active animation on target change and collapses motion when reduceMotion is true', async () => {
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <RootProviders>{children}</RootProviders>
      );

      const { result: motionCfg } = await renderHook(() => useMotionConfig(), { wrapper });
      expect(motionCfg.current.reduceMotion).toBe(false);

      const { rerender } = await renderHook(
        ({ target, reduce }: { target: number; reduce: boolean }) =>
          useInterruptibleSpring(target, { reduceMotionOverride: reduce }),
        { initialProps: { target: 0, reduce: false }, wrapper },
      );

      await rerender({ target: 120, reduce: false });
      expect(mockCancelAnimation).toHaveBeenCalled();

      const { result: instantResult } = await renderHook(
        () => useInterruptibleSpring(84, { reduceMotionOverride: true }),
        { wrapper },
      );
      expect(instantResult.current.sharedValue.value).toBe(84);

      const { result: pressResult } = await renderHook(
        () => usePressMotion({ reduceMotionOverride: true }),
        { wrapper },
      );
      await act(async () => {
        pressResult.current.onPressIn();
      });
      // Under reduceMotion, scale travel is disabled (stays 1)
      expect(pressResult.current.scale.value).toBe(1);
    });

    it('AnimatedPresence renders visible children and hides when visible=false', async () => {
      const { rerender } = await render(
        <RootProviders>
          <AnimatedPresence visible>
            <RNText>Görünür İçerik</RNText>
          </AnimatedPresence>
        </RootProviders>,
      );
      expect(screen.getByText('Görünür İçerik')).toBeTruthy();

      await rerender(
        <RootProviders>
          <AnimatedPresence visible={false}>
            <RNText>Görünür İçerik</RNText>
          </AnimatedPresence>
        </RootProviders>,
      );
      // AnimatedPresence deliberately keeps the subtree mounted while the exit animation
      // runs (visible=false only disables hit-testing), so the dismissal is never cut off.
      expect(screen.getByText('Görünür İçerik')).toBeTruthy();
      // The mocked worklet never fires the timing callback, so the component's safety-ceiling
      // timer (exit duration + press.max) performs the unmount. Assert the real contract:
      // the content disappears, without pinning the exact frame it happens on.
      await waitFor(() => expect(screen.queryByText('Görünür İçerik')).toBeNull());
    });

    it('exposes all 10 V5 motion presets with interruptible UI-thread hooks and Reduce Motion guards', async () => {
      expect(MOTION_PRESET_NAMES).toHaveLength(10);
      expect(MOTION_PRESET_NAMES).toEqual(
        expect.arrayContaining([
          'press',
          'focusSelect',
          'contentReveal',
          'nativeStack',
          'sheetDialog',
          'accordion',
          'tabLens',
          'reorderMatching',
          'success',
          'progress',
        ]),
      );

      for (const name of MOTION_PRESET_NAMES) {
        const preset = MOTION_PRESETS[name];
        expect(preset.interruptible).toBe(true);
        expect(preset.defaultDurationMs).toBeGreaterThanOrEqual(preset.durationRangeMs[0]);
        expect(preset.defaultDurationMs).toBeLessThanOrEqual(preset.durationRangeMs[1]);
      }

      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <RootProviders>{children}</RootProviders>
      );

      const { result: revealRes } = await renderHook(
        () => useContentRevealMotion({ reduceMotionOverride: true }),
        { wrapper },
      );
      expect(revealRes.current.translateY.value).toBe(0);

      const { result: accRes, rerender: rerenderAcc } = await renderHook(
        ({ expanded }: { expanded: boolean }) => useAccordionMotion(expanded),
        { initialProps: { expanded: false }, wrapper },
      );
      expect(accRes.current.progress.value).toBe(0);
      await rerenderAcc({ expanded: true });
      expect(mockCancelAnimation).toHaveBeenCalled();
      expect(accRes.current.progress.value).toBe(1);

      const { result: progRes, rerender: rerenderProg } = await renderHook(
        ({ value }: { value: number }) => useProgressMotion(value),
        { initialProps: { value: 20 }, wrapper },
      );
      await rerenderProg({ value: 85 });
      expect(progRes.current.animatedValue.value).toBe(85);
      expect(isWebNativeGlassAvailable()).toBe(false);
    });

    it('keeps TabsLayout mounted across 500x750 -> 900x750 -> 500x750 resize transitions', async () => {
      const originalOs = Platform.OS;
      const prevWindow = Dimensions.get('window');
      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });

      try {
        await act(async () => {
          Dimensions.set({ window: { width: 500, height: 750, scale: 2, fontScale: 1 } });
        });
        await render(
          <RootProviders>
            <TabsLayout />
          </RootProviders>,
        );
        expect(screen.getByTestId('adaptive-tabs-shell')).toBeTruthy();
        expect(screen.getByTestId('expo-router-js-tabs')).toBeTruthy();
        expect(screen.queryByTestId('adaptive-nav-rail')).toBeNull();

        await act(async () => {
          Dimensions.set({ window: { width: 900, height: 750, scale: 2, fontScale: 1 } });
        });
        expect(screen.getByTestId('adaptive-tabs-shell')).toBeTruthy();
        expect(screen.getByTestId('adaptive-nav-rail')).toBeTruthy();
        expect(screen.getByTestId('expo-router-js-tabs')).toBeTruthy();

        await act(async () => {
          Dimensions.set({ window: { width: 500, height: 750, scale: 2, fontScale: 1 } });
        });
        expect(screen.queryByTestId('adaptive-nav-rail')).toBeNull();
        expect(screen.getByTestId('expo-router-js-tabs')).toBeTruthy();
      } finally {
        await act(async () => {
          Dimensions.set({ window: prevWindow });
        });
        Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
      }
    });
  });

  describe('4. Tab Shells, Insets & GlassLab', () => {
    it('useTabBarInset computes scrollBottomPadding clearing tab bar and safe area', async () => {
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <RootProviders>{children}</RootProviders>
      );
      const { result } = await renderHook(() => useTabBarInset(), { wrapper });
      expect(result.current.scrollBottomPadding).toBeGreaterThanOrEqual(72);
    });

    it('renders all 5 clean tab shells with F3/F5 slot containers and zero fake data', async () => {
      await render(
        <RootProviders>
          <HomeTabScreen />
          <ExploreTabScreen />
          <MyLearningTabScreen />
          <SavedTabScreen />
          <SearchTabScreen />
        </RootProviders>,
      );

      expect(screen.getByTestId('tab-slot-home')).toBeTruthy();
      expect(screen.getByTestId('tab-slot-explore')).toBeTruthy();
      expect(screen.getByTestId('tab-slot-my-learning')).toBeTruthy();
      expect(screen.getByTestId('tab-slot-saved')).toBeTruthy();
      expect(screen.getByTestId('tab-slot-search')).toBeTruthy();
    });

    it('renders __DEV__ GlassLab with high-contrast pattern and interactive toggles', async () => {
      await render(
        <RootProviders>
          <GlassLabScreen />
        </RootProviders>,
      );

      expect(screen.getByTestId('glass-lab-pattern')).toBeTruthy();
      expect(screen.getByTestId('glass-lab-pattern').props.accessibilityLabel).toBe('BEUN Kırılma & Kontrast Deseni');
      expect(screen.getByTestId('glass-lab-lens')).toBeTruthy();

      const fallbackToggle = screen.getByTestId('glass-lab-toggle-fallback');
      await fireEvent(fallbackToggle, 'valueChange', true);
      expect(screen.getByTestId('glass-lab-status-badge')).toBeTruthy();
    });
  });

  describe('5. Static Prohibition Verification (NO expo-blur / BlurView)', () => {
    it('contains zero occurrences of expo-blur or BlurView across src/ and modules/', () => {
      const rootDir = path.resolve(__dirname, '../..');
      const scanDirs = [path.join(rootDir, 'src'), path.join(rootDir, 'modules')];
      const forbiddenPattern = /\b(expo-blur|BlurView|@react-native-community\/blur)\b/;
      const matches: string[] = [];

      function walk(dir: string) {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
          } else if (/\.(ts|tsx|js|jsx|kt|swift|gradle|podspec|json)$/.test(entry.name)) {
            const content = fs.readFileSync(full, 'utf8');
            if (forbiddenPattern.test(content)) {
              matches.push(path.relative(rootDir, full));
            }
          }
        }
      }

      scanDirs.forEach(walk);
      expect(matches).toEqual([]);
    });
  });
});
