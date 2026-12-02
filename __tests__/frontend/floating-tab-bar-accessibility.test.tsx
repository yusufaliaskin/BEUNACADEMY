import React from 'react';
import { Dimensions, Platform, StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { RootProviders } from '@/providers/RootProviders';
import { BEUN_TABS, FloatingCapsuleTabBar } from '@/design-system/navigation';

jest.mock('react-native-reanimated', () => {
  const View = jest.requireActual<typeof import('react-native')>('react-native').View;
  return {
    __esModule: true, default: { View, createAnimatedComponent: (component: unknown) => component },
    useAnimatedStyle: (fn: () => unknown) => fn(),
    useSharedValue: (value: number) => ({ value, set: jest.fn() }),
    useReducedMotion: () => false, withTiming: (value: number) => value,
    withSpring: (value: number) => value, cancelAnimation: jest.fn(),
  };
});

function createTabBarProps() {
  const routes = BEUN_TABS.map((tab, index) => ({ key: `${tab.name}-${index}`, name: tab.name }));
  const descriptors = Object.fromEntries(
    BEUN_TABS.map((tab, index) => [
      routes[index]!.key,
      { options: { title: tab.label, tabBarAccessibilityLabel: tab.accessibilityLabel } },
    ]),
  );

  return {
    state: {
      index: 0,
      routes,
      routeNames: BEUN_TABS.map((tab) => tab.name),
      key: 'accessibility-tabs',
      stale: false as const,
      type: 'tab' as const,
      history: [{ type: 'route' as const, key: routes[0]!.key }],
    },
    descriptors: descriptors as never,
    emitter: { emit: jest.fn(() => ({ defaultPrevented: false })) } as never,
    navigateToTab: jest.fn(),
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
  };
}

describe('FloatingCapsuleTabBar accessibility sizing', () => {
  it('keeps five named, focusable tabs and platform-sized targets at 320dp with 200% text', async () => {
    const previousWindow = Dimensions.get('window');
    await React.act(async () => {
      Dimensions.set({ window: { width: 320, height: 640, scale: 2, fontScale: 2 } });
    });

    try {
      await render(
        <RootProviders>
          <FloatingCapsuleTabBar {...createTabBarProps()} />
        </RootProviders>,
      );

      const tabs = screen.getAllByRole('tab');
      expect(tabs).toHaveLength(5);
      expect(tabs.map((tab) => tab.props.accessibilityLabel)).toEqual(
        BEUN_TABS.map((tab) => tab.accessibilityLabel),
      );
      expect(tabs.every((tab) => tab.props.focusable)).toBe(true);
      expect(['Ana', 'Keşif', 'Öğren', 'Kayıt', 'Ara'].every((label) => screen.getByText(label))).toBe(
        true,
      );
      expect(
        tabs.every((tab) => (StyleSheet.flatten(tab.props.style)?.minHeight ?? 0) >= (Platform.OS === 'ios' ? 44 : 48)),
      ).toBe(true);
      expect(screen.getByText('Ana').props.maxFontSizeMultiplier).toBe(2);

      await fireEvent(tabs[1]!, 'focus');
      expect(StyleSheet.flatten(screen.getAllByRole('tab')[1]!.props.style)).toMatchObject({
        borderWidth: 2,
      });
    } finally {
      await React.act(async () => {
        Dimensions.set({ window: previousWindow });
      });
    }
  });
});
