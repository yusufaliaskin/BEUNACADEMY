import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { Dimensions, Platform, StyleSheet, View } from 'react-native';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { DARK_COLORS, LIGHT_COLORS } from '@/design-system/tokens';
import { Screen } from '@/design-system/primitives';
import {
  BEUN_TABS,
  FLOATING_TAB_BAR_HEIGHT,
  getFloatingTabBarMetrics,
  useTabBarInset,
} from '@/design-system/navigation';
import { BeunTabBar } from '@/design-system/navigation/BeunTabBar.android';

const mockIsNativeGlassAvailable = jest.fn(() => true);
const mockNativeGlassRender = jest.fn();

jest.mock('../../modules/beun-liquid-glass/src/nativeBridge', () => {
  const actualReact = jest.requireActual<typeof import('react')>('react');
  const { View: RNView } = jest.requireActual<typeof import('react-native')>('react-native');

  const MockNativeGlassView = (props: Record<string, unknown>) => {
    mockNativeGlassRender(props);
    return actualReact.createElement(
      RNView,
      { ...props, testID: (props.testID as string | undefined) ?? 'beun-liquid-glass-native' },
      props.children as React.ReactNode,
    );
  };

  return {
    isNativeGlassAvailable: () => mockIsNativeGlassAvailable(),
    getNativeGlassView: () => MockNativeGlassView,
  };
});

jest.mock('react-native-reanimated', () => {
  const { View: RNView } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: {
      View: RNView,
      createAnimatedComponent: (component: unknown) => component,
    },
    useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
    useSharedValue: (initial: number) => {
      const sv = {
        value: initial,
        get: () => sv.value,
        set: (next: number | ((prev: number) => number)) => {
          sv.value = typeof next === 'function' ? next(sv.value) : next;
        },
      };
      return sv;
    },
    useReducedMotion: () => false,
    withTiming: (value: number) => value,
    withSpring: (value: number) => value,
    cancelAnimation: jest.fn(),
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

jest.mock('@/services/device/deviceCapabilities', () => ({
  triggerLightHaptic: jest.fn(() => Promise.resolve()),
}));

function createExpoRouterTabBarProps(
  activeIndex = 0,
  overrides?: {
    bottomInset?: number;
    navigateToTab?: jest.Mock;
    emit?: jest.Mock;
  },
): BottomTabBarProps {
  const routes = BEUN_TABS.map((tab, index) => ({
    key: `${tab.name}-${index}`,
    name: tab.name,
  }));

  const navigateToTab = overrides?.navigateToTab ?? jest.fn();
  const emit = overrides?.emit ?? jest.fn(() => ({ defaultPrevented: false }));

  const descriptors = Object.fromEntries(
    BEUN_TABS.map((tab, index) => [
      routes[index]!.key,
      {
        options: {
          title: tab.label,
          tabBarAccessibilityLabel: tab.accessibilityLabel,
        },
        route: routes[index]!,
        navigation: { navigate: navigateToTab, emit },
        render: () => null,
      },
    ]),
  );

  return {
    state: {
      index: activeIndex,
      routes,
    },
    descriptors: descriptors as never,
    emitter: { emit } as never,
    navigateToTab,
    insets: {
      top: 24,
      right: 0,
      bottom: overrides?.bottomInset ?? 24,
      left: 0,
    },
  };
}

interface TreeNode {
  type?: string;
  props?: Record<string, unknown>;
  children?: (TreeNode | string)[] | null;
}

function walkTree(
  node: TreeNode | string | null | undefined,
  visit: (node: TreeNode, order: number) => void,
  counter = { value: 0 },
): void {
  if (!node || typeof node === 'string') return;
  visit(node, counter.value++);
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      walkTree(child, visit, counter);
    }
  }
}

describe('Android Navbar Repair (P0-NAV & P0-LAYOUT Regression Suite)', () => {
  const originalOs = Platform.OS;
  const originalWindow = Dimensions.get('window');

  beforeEach(async () => {
    mockIsNativeGlassAvailable.mockReturnValue(true);
    mockNativeGlassRender.mockClear();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    await act(async () => {
      Dimensions.set({ window: { width: 412, height: 915, scale: 2.625, fontScale: 1 } });
    });
  });

  afterEach(async () => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    await act(async () => {
      Dimensions.set({ window: originalWindow });
    });
  });

  it('uses safe static Android surface instead of unverified native AGSL BeunLiquidGlassView even in full glass mode', async () => {
    const props = createExpoRouterTabBarProps(0);

    await render(
      <SafeAreaInsetsContext.Provider value={{ top: 24, right: 0, bottom: 24, left: 0 }}>
        <ThemeProvider initialPreference="light" initialLiquidGlassMode="full">
          <BeunTabBar {...props} />
        </ThemeProvider>
      </SafeAreaInsetsContext.Provider>,
    );

    expect(mockNativeGlassRender).not.toHaveBeenCalled();
    expect(screen.queryByTestId('beun-liquid-glass-native')).toBeNull();
    expect(screen.getByTestId('beun-liquid-glass-fallback')).toBeTruthy();
  });

  it('overrides onMeasure and onLayout in Kotlin BeunLiquidGlassView so LinearLayout never displaces RN children offscreen', () => {
    const ktPath = path.resolve(
      __dirname,
      '../../modules/beun-liquid-glass/android/src/main/java/dev/beun/liquidglass/BeunLiquidGlassView.kt',
    );
    const source = fs.readFileSync(ktPath, 'utf8');

    expect(source).toMatch(/override\s+fun\s+onMeasure\s*\(/);
    expect(source).toMatch(/override\s+fun\s+onLayout\s*\(/);
    expect(source).not.toMatch(/super\.onLayout\s*\(/);
  });

  it.each(['light', 'dark'] as const)(
    'renders all 5 tabs, 5 visible icons, and 5 readable Turkish labels with >=48dp touch targets in %s theme',
    async (mode) => {
      const palette = mode === 'dark' ? DARK_COLORS : LIGHT_COLORS;
      const props = createExpoRouterTabBarProps(0);

      await render(
        <SafeAreaInsetsContext.Provider value={{ top: 24, right: 0, bottom: 24, left: 0 }}>
          <ThemeProvider initialPreference={mode} initialLiquidGlassMode="full">
            <BeunTabBar {...props} />
          </ThemeProvider>
        </SafeAreaInsetsContext.Provider>,
      );

      const tabs = screen.getAllByRole('tab');
      expect(tabs).toHaveLength(5);

      for (let index = 0; index < BEUN_TABS.length; index += 1) {
        const tab = BEUN_TABS[index]!;
        const tabButton = screen.getByTestId(`tab-item-${tab.name}`);
        const iconNode = screen.getByTestId(`tab-icon-${tab.name}`);
        const labelNode = screen.getByTestId(`tab-label-${tab.name}`);

        const buttonStyle = StyleSheet.flatten(tabButton.props.style);
        expect(buttonStyle.minHeight).toBeGreaterThanOrEqual(48);
        expect(buttonStyle.minWidth).toBeGreaterThanOrEqual(48);
        expect(buttonStyle.opacity ?? 1).toBeGreaterThan(0);

        const labelStyle = StyleSheet.flatten(labelNode.props.style);
        const labelText =
          typeof labelNode.props.children === 'string'
            ? labelNode.props.children
            : String(labelNode.props.children ?? '');
        expect(labelText.trim().length).toBeGreaterThan(0);
        expect(labelStyle.opacity ?? 1).toBeGreaterThan(0);

        const iconStyle = StyleSheet.flatten(iconNode.props.style);
        const iconColor = iconNode.props.color ?? iconStyle?.color;
        expect(iconStyle?.opacity ?? 1).toBeGreaterThan(0);

        const expectedColor = index === 0 ? palette.accent.primary : palette.text.secondary;
        expect(iconColor).toBe(expectedColor);
        expect(labelStyle.color).toBe(expectedColor);
        expect(expectedColor).not.toBe(palette.glass.fallback);
      }

      // Active and inactive colors are visually distinct
      expect(palette.accent.primary).not.toBe(palette.text.secondary);
    },
  );

  it('invokes emitter.emit + navigateToTab (Expo Router) AND supports navigation.emit + navigation.navigate fallback on tab press', async () => {
    const emit = jest.fn(() => ({ defaultPrevented: false }));
    const navigateToTab = jest.fn();
    const props = createExpoRouterTabBarProps(0, { emit, navigateToTab });

    await render(
      <SafeAreaInsetsContext.Provider value={{ top: 24, right: 0, bottom: 24, left: 0 }}>
        <ThemeProvider initialPreference="light">
          <BeunTabBar {...props} />
        </ThemeProvider>
      </SafeAreaInsetsContext.Provider>,
    );

    for (let index = 1; index < BEUN_TABS.length; index += 1) {
      const tab = BEUN_TABS[index]!;
      await fireEvent.press(screen.getByTestId(`tab-item-${tab.name}`));
      expect(emit).toHaveBeenCalledWith({
        type: 'tabPress',
        target: `${tab.name}-${index}`,
        canPreventDefault: true,
      });
      expect(navigateToTab).toHaveBeenCalledWith(`${tab.name}-${index}`);
    }

    // Verify React Navigation style (navigation.emit + navigation.navigate) works when emitter/navigateToTab are absent
    const navEmit = jest.fn(() => ({ defaultPrevented: false }));
    const navNavigate = jest.fn();
    const reactNavProps = {
      ...createExpoRouterTabBarProps(0),
      emitter: undefined,
      navigateToTab: undefined,
      navigation: {
        emit: navEmit,
        navigate: navNavigate,
      },
    } as unknown as BottomTabBarProps;

    await render(
      <SafeAreaInsetsContext.Provider value={{ top: 24, right: 0, bottom: 24, left: 0 }}>
        <ThemeProvider initialPreference="light">
          <BeunTabBar {...reactNavProps} />
        </ThemeProvider>
      </SafeAreaInsetsContext.Provider>,
    );

    await fireEvent.press(screen.getByTestId('tab-item-explore'));
    expect(navEmit).toHaveBeenCalledWith({
      type: 'tabPress',
      target: 'explore-1',
      canPreventDefault: true,
    });
    expect(navNavigate).toHaveBeenCalledWith('explore', undefined);
  });

  it('enforces safe Android layer order: surface/fallback and active lens strictly behind tab items with zero overlay elevation', async () => {
    const props = createExpoRouterTabBarProps(1);

    const rendered = await render(
      <SafeAreaInsetsContext.Provider value={{ top: 24, right: 0, bottom: 24, left: 0 }}>
        <ThemeProvider initialPreference="light">
          <BeunTabBar {...props} />
        </ThemeProvider>
      </SafeAreaInsetsContext.Provider>,
    );

    const tree = rendered.toJSON() as TreeNode;
    let fallbackOrder = -1;
    let lensOrder = -1;
    let firstTabOrder = Number.POSITIVE_INFINITY;
    let fallbackElevation = 0;
    let lensElevation = 0;
    let lensZIndex = 0;
    const tabZIndices: number[] = [];

    walkTree(tree, (node, order) => {
      const testID = node.props?.testID;
      const flat = StyleSheet.flatten(node.props?.style as never) ?? {};
      if (testID === 'beun-liquid-glass-fallback') {
        fallbackOrder = order;
        fallbackElevation = Number(flat.elevation ?? 0);
      } else if (testID === 'beun-tab-bar-lens') {
        lensOrder = order;
        lensElevation = Number(flat.elevation ?? 0);
        lensZIndex = Number(flat.zIndex ?? 0);
      } else if (typeof testID === 'string' && testID.startsWith('tab-item-')) {
        firstTabOrder = Math.min(firstTabOrder, order);
        tabZIndices.push(Number(flat.zIndex ?? 0));
      }
    });

    expect(fallbackOrder).toBeGreaterThanOrEqual(0);
    expect(lensOrder).toBeGreaterThan(fallbackOrder);
    expect(firstTabOrder).toBeGreaterThan(lensOrder);
    expect(fallbackElevation).toBe(0);
    expect(lensElevation).toBe(0);
    expect(tabZIndices).toHaveLength(5);
    for (const z of tabZIndices) {
      expect(z).toBeGreaterThanOrEqual(lensZIndex);
    }
  });

  it.each([
    { label: 'zero inset', bottomInset: 0 },
    { label: 'Android gesture nav (24dp)', bottomInset: 24 },
    { label: 'Android 3-button nav (48dp)', bottomInset: 48 },
  ])(
    'guarantees scrollBottomPadding strictly clears floating tab bar visual footprint for $label',
    async ({ bottomInset }) => {
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <SafeAreaInsetsContext.Provider value={{ top: 24, right: 0, bottom: bottomInset, left: 0 }}>
          <ThemeProvider initialPreference="light">{children}</ThemeProvider>
        </SafeAreaInsetsContext.Provider>
      );

      const { result } = await renderHook(() => useTabBarInset(), { wrapper });
      const metrics = getFloatingTabBarMetrics({
        safeBottomInset: bottomInset,
        isShortLandscape: false,
        isMediumOrLarger: false,
        os: 'android',
      });

      expect(metrics.capsuleHeight).toBe(FLOATING_TAB_BAR_HEIGHT);
      expect(metrics.visualFootprint).toBe(metrics.capsuleHeight + metrics.bottomMargin + bottomInset);
      expect(result.current.visualFootprint).toBe(metrics.visualFootprint);
      expect(result.current.scrollBottomPadding).toBeGreaterThanOrEqual(metrics.visualFootprint + 24);
      expect(result.current.nonScrollBottomPadding).toBeGreaterThan(metrics.visualFootprint);

      // Verify Screen applies exact scrollBottomPadding with zero double padding
      const rendered = await render(
        <SafeAreaInsetsContext.Provider value={{ top: 24, right: 0, bottom: bottomInset, left: 0 }}>
          <ThemeProvider initialPreference="light">
            <Screen
              scroll
              tabBarHeight={result.current.tabBarHeight}
              safeBottomInset={result.current.safeBottomInset}
              testID="home-occlusion-probe"
            >
              <View testID="bottom-course-card" />
            </Screen>
          </ThemeProvider>
        </SafeAreaInsetsContext.Provider>,
      );

      let scrollNode: TreeNode | null = null;
      walkTree(rendered.toJSON() as TreeNode, (node) => {
        if (node.type === 'RCTScrollView' || node.type === 'ScrollView') {
          scrollNode = node;
        }
      });
      expect(scrollNode).not.toBeNull();
      const scrollProps = (scrollNode as unknown as TreeNode).props ?? {};
      const contentStyle = StyleSheet.flatten(scrollProps.contentContainerStyle as never);
      expect(contentStyle.paddingBottom).toBe(result.current.scrollBottomPadding);
      const indicatorInsets = scrollProps.scrollIndicatorInsets as { bottom?: number } | undefined;
      expect(indicatorInsets?.bottom).toBeGreaterThanOrEqual(metrics.visualFootprint);
    },
  );
});
