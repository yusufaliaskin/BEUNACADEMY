import React from 'react';
import { Dimensions, Platform, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { RootProviders } from '@/providers/RootProviders';
import { ThemeProvider } from '@/providers/ThemeProvider';
import {
  BEUN_TABS,
  AdaptiveNavigationRail,
  FloatingCapsuleTabBar,
  getTabDisplayLabel,
  getTabNarrowLabel,
  getTabSelectionA11yProps,
} from '@/design-system/navigation';
import { Card, Progress, TextField, getFocusRingStyle, WEB_UA_OUTLINE_SUPPRESSION } from '@/design-system/primitives';
import {
  DARK_COLORS,
  HIGH_CONTRAST_DARK_COLORS,
  HIGH_CONTRAST_LIGHT_COLORS,
  LIGHT_COLORS,
  type ThemeColors,
} from '@/design-system/tokens';

/**
 * Selected-state a11y contract shared by the capsule tab bar and the adaptive rail.
 * Native Pressable consumes `aria-selected` into `accessibilityState.selected`, so the
 * explicit web attribute is asserted through the shared helper that both components spread.
 */
function expectSelectionA11yContract(selectedFlags: readonly boolean[]) {
  expect(selectedFlags.map((selected) => getTabSelectionA11yProps(selected))).toEqual(
    selectedFlags.map((selected) => ({
      accessibilityState: { selected },
      'aria-selected': selected,
    })),
  );
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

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
      key: 'home-fix-tabs',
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

describe('Home/shared shell fixes (F1-F8)', () => {
  const themes: readonly { name: string; colors: ThemeColors }[] = [
    { name: 'light', colors: LIGHT_COLORS },
    { name: 'dark', colors: DARK_COLORS },
    { name: 'high-contrast-light', colors: HIGH_CONTRAST_LIGHT_COLORS },
    { name: 'high-contrast-dark', colors: HIGH_CONTRAST_DARK_COLORS },
  ];

  it.each(themes)('keeps the progress track >= 3:1 on card surfaces and the fill >= 3:1 against track and surface ($name)', ({ colors }) => {
    for (const surface of [colors.surface, colors.canvas]) {
      expect(contrastRatio(colors.progress.track, surface)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(colors.progress.fill, surface)).toBeGreaterThanOrEqual(3);
    }
    expect(contrastRatio(colors.progress.fill, colors.progress.track)).toBeGreaterThanOrEqual(3);
  });

  it('renders Progress with the dedicated track and fill tokens in light and dark themes', async () => {
    const light = await render(
      <ThemeProvider initialPreference="light">
        <Progress value={45} showPercent={false} testID="progress-light" />
      </ThemeProvider>,
    );
    const lightTree = JSON.stringify(light.toJSON()).toUpperCase();
    expect(lightTree).toContain(LIGHT_COLORS.progress.track.toUpperCase());
    expect(lightTree).toContain(LIGHT_COLORS.progress.fill.toUpperCase());
    await light.unmount();

    const dark = await render(
      <ThemeProvider initialPreference="dark">
        <Progress value={45} showPercent={false} testID="progress-dark" />
      </ThemeProvider>,
    );
    const darkTree = JSON.stringify(dark.toJSON()).toUpperCase();
    expect(darkTree).toContain(DARK_COLORS.progress.track.toUpperCase());
    expect(darkTree).toContain(DARK_COLORS.progress.fill.toUpperCase());
  });

  it('keeps full tab labels at standard widths and uses the narrow home label only below 340dp', () => {
    const home = BEUN_TABS.find((tab) => tab.name === 'home')!;
    const saved = BEUN_TABS.find((tab) => tab.name === 'saved')!;
    expect(home.label).toBe('Ana Sayfa');
    expect(home.accessibilityLabel).toBe('Ana Sayfa sekmesi');
    expect(getTabDisplayLabel(home, 320)).toBe('Ana Sayfa');
    expect(getTabNarrowLabel(home, 320)).toBe('Ana');
    expect(getTabNarrowLabel(home, 339)).toBe('Ana');
    expect(getTabNarrowLabel(home, 340)).toBe('Ana Sayfa');
    expect(getTabNarrowLabel(home, 390)).toBe('Ana Sayfa');
    expect(getTabNarrowLabel(saved, 320)).toBe('Kayıtlı');
    expect(getTabNarrowLabel(saved, 600)).toBe('Kaydedilenler');
  });

  it('renders 320dp capsule tabs with fitted labels and aria-selected state', async () => {
    const previousWindow = Dimensions.get('window');
    await act(async () => {
      Dimensions.set({ window: { width: 320, height: 640, scale: 2, fontScale: 1 } });
    });
    try {
      await render(
        <RootProviders>
          <FloatingCapsuleTabBar {...createTabBarProps()} />
        </RootProviders>,
      );
      const tabs = screen.getAllByRole('tab');
      expect(tabs).toHaveLength(5);
      const selectedFlags = BEUN_TABS.map((_, index) => index === 0);
      expectSelectionA11yContract(selectedFlags);
      expect(tabs.map((tab) => tab.props.accessibilityState)).toEqual(
        selectedFlags.map((selected) => ({ selected })),
      );
      expect(tabs.map((tab) => tab.props.accessibilityLabel)).toEqual(
        BEUN_TABS.map((tab) => tab.accessibilityLabel),
      );
      expect(['Ana', 'Keşfet', 'Öğrenim', 'Kayıtlı', 'Arama'].every((label) => screen.getByText(label))).toBe(true);
    } finally {
      await act(async () => {
        Dimensions.set({ window: previousWindow });
      });
    }
  });

  it('renders rail items with aria-selected state', async () => {
    await render(
      <RootProviders>
        <AdaptiveNavigationRail activeTab="home" onSelectTab={jest.fn()} />
      </RootProviders>,
    );
    expectSelectionA11yContract(BEUN_TABS.map((tab) => tab.name === 'home'));
    for (const tab of BEUN_TABS) {
      const item = screen.getByTestId(`rail-item-${tab.name}`);
      expect(item.props.accessibilityState).toEqual({ selected: tab.name === 'home' });
    }
  });

  it('keeps non-editable TextField inputs out of the keyboard tab order on web and native', async () => {
    const originalOs = Platform.OS;
    try {
      Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
      const view = await render(
        <ThemeProvider initialPreference="light">
          <TextField label="Ara" editable={false} value="" />
        </ThemeProvider>,
      );
      const readOnlyInput = view.getByLabelText('Ara');
      expect(readOnlyInput.props.focusable).toBe(false);
      expect(readOnlyInput.props.tabIndex).toBe(-1);
      await view.unmount();

      const editableView = await render(
        <ThemeProvider initialPreference="light">
          <TextField label="Ara" value="" />
        </ThemeProvider>,
      );
      const editableInput = editableView.getByLabelText('Ara');
      expect(editableInput.props.focusable).toBe(true);
      expect(editableInput.props.tabIndex).toBeUndefined();

      Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
      await editableView.unmount();
      const nativeView = await render(
        <ThemeProvider initialPreference="light">
          <TextField label="Ara" editable={false} value="" />
        </ThemeProvider>,
      );
      expect(nativeView.getByLabelText('Ara').props.focusable).toBe(false);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    }
  });

  it('produces token focus rings for web and native platforms and suppresses the UA outline on web', () => {
    const originalOs = Platform.OS;
    try {
      expect(getFocusRingStyle(LIGHT_COLORS.focus, false)).toBeUndefined();
      // The module-level suppression constant is evaluated against the active platform at import.
      expect(WEB_UA_OUTLINE_SUPPRESSION).toBeUndefined();

      Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
      const webRing = getFocusRingStyle(LIGHT_COLORS.focus, true) as unknown as Record<string, unknown>;
      expect(webRing).toMatchObject({
        outlineStyle: 'solid',
        outlineWidth: 2,
        outlineColor: LIGHT_COLORS.focus,
        outlineOffset: 2,
      });
      let webSuppression: unknown;
      jest.isolateModules(() => {
        // The isolated registry re-evaluates Platform, so switch it to web before loading focusRing.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const isolatedReactNative = require('react-native') as typeof import('react-native');
        Object.defineProperty(isolatedReactNative.Platform, 'OS', { value: 'web', configurable: true });
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        webSuppression = require('@/design-system/primitives/focusRing').WEB_UA_OUTLINE_SUPPRESSION;
      });
      expect(webSuppression).toMatchObject({ outlineStyle: 'none', outlineWidth: 0 });

      Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
      const nativeRing = StyleSheet.flatten(getFocusRingStyle(DARK_COLORS.focus, true));
      expect(nativeRing).toMatchObject({ borderColor: DARK_COLORS.focus, borderWidth: 2 });
      expect(WEB_UA_OUTLINE_SUPPRESSION).toBeUndefined();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    }
  });

  it('keeps Card pressables focusable and pressable', async () => {
    const onPress = jest.fn();
    await render(
      <ThemeProvider initialPreference="light">
        <Card onPress={onPress} testID="pressable-card">
          {null}
        </Card>
      </ThemeProvider>,
    );
    const card = screen.getByTestId('pressable-card');
    expect(card.props.accessibilityRole).toBe('button');
    expect(typeof card.props.onFocus).toBe('function');
    expect(typeof card.props.onBlur).toBe('function');
    await fireEvent.press(card);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
