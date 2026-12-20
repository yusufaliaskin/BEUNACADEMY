import React from 'react';
import { Dimensions, Text as RNText } from 'react-native';
import { act, render, screen, fireEvent } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import {
  AdaptiveSplitView,
  getAdaptiveLayoutMetrics,
  getFittingGridColumns,
  getWindowSizeClass,
} from '@/design-system/layout';
import { AdaptiveNavigationRail } from '@/design-system/navigation/AdaptiveNavigationRail';
import { BEUN_TABS, getTabDisplayLabel } from '@/design-system/navigation/tabsConfig';
import { BrandLogo, Screen, TextField } from '@/design-system/primitives';
import { ThemeProvider, useTheme } from '@/providers/ThemeProvider';
import { RootProviders } from '@/providers/RootProviders';
import { useAppServices } from '@/providers/AppServicesProvider';

jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual<typeof import('react-native-safe-area-context')>('react-native-safe-area-context');
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    ...actual,
    SafeAreaProvider: ({ children }: { children: React.ReactNode }) =>
      ReactActual.createElement(View, null, children),
    SafeAreaView: ({
      children,
      style,
      testID,
    }: {
      children: React.ReactNode;
      style?: ReactNative.StyleProp<ReactNative.ViewStyle>;
      testID?: string;
    }) => ReactActual.createElement(View, { style, testID }, children),
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    initialWindowMetrics: {
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, right: 0, bottom: 0, left: 0 },
    },
  };
});

jest.mock('react-native-gesture-handler', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    GestureHandlerRootView: ({
      children,
      style,
    }: {
      children: React.ReactNode;
      style?: ReactNative.StyleProp<ReactNative.ViewStyle>;
    }) => ReactActual.createElement(View, { style }, children),
  };
});

function DefaultThemeAndServicesProbe() {
  const { resolvedMode, themePreference, colors } = useTheme();
  const services = useAppServices();
  return (
    <>
      <RNText testID="default-pref">{themePreference}</RNText>
      <RNText testID="default-mode">{resolvedMode}</RNText>
      <RNText testID="default-canvas">{colors.canvas}</RNText>
      <RNText testID="has-services">{String(Boolean(services?.auth && services?.catalog))}</RNText>
    </>
  );
}

describe('V2 Adaptive Layout, White-First Default & AppServicesProvider', () => {
  it('fits course columns to measured content width and text scale', () => {
    expect(getFittingGridColumns(320, 3, 1)).toBe(1);
    expect(getFittingGridColumns(548, 3, 1)).toBe(2);
    expect(getFittingGridColumns(732, 3, 1)).toBe(3);
    expect(getFittingGridColumns(548, 3, 1.5)).toBe(1);
    expect(getFittingGridColumns(732, 2, 1)).toBe(2);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('classifies all 5 V2 window size classes across 320/390/600/840/1200dp', () => {
    expect(getWindowSizeClass(320)).toBe('compact-narrow');
    expect(getWindowSizeClass(390)).toBe('compact');
    expect(getWindowSizeClass(600)).toBe('medium');
    expect(getWindowSizeClass(840)).toBe('expanded');
    expect(getWindowSizeClass(1200)).toBe('large');

    const m320 = getAdaptiveLayoutMetrics(320, 640, 1);
    expect(m320.gutter).toBe(16);
    expect(m320.columns).toBe(1);
    expect(m320.navigationMode).toBe('bottom-tabs');

    const m390 = getAdaptiveLayoutMetrics(390, 844, 1);
    expect(m390.gutter).toBe(20);
    expect(m390.columns).toBe(1);
    expect(m390.navigationMode).toBe('bottom-tabs');

    const m600 = getAdaptiveLayoutMetrics(600, 960, 1);
    expect(m600.gutter).toBe(24);
    expect(m600.columns).toBe(2);
    expect(m600.navigationMode).toBe('rail');
    expect(m600.isMediumOrLarger).toBe(true);

    const m840 = getAdaptiveLayoutMetrics(840, 1080, 1);
    expect(m840.gutter).toBe(32);
    expect(m840.columns).toBe(3);
    expect(m840.navigationMode).toBe('sidebar');

    const m1200 = getAdaptiveLayoutMetrics(1200, 900, 1);
    expect(m1200.gutter).toBe(32);
    expect(m1200.columns).toBe(4);
    expect(m1200.navigationMode).toBe('sidebar');
    expect(m1200.readingMaxWidth).toBe(720);
    expect(m1200.authFormMaxWidth).toBe(420);
    expect(m1200.dialogMaxWidth).toBe(520);
  });

  it('defaults RootProviders to the system theme and wires AppServicesProvider', async () => {
    await render(
      <RootProviders initialAuthStatus="unauthenticated">
        <DefaultThemeAndServicesProbe />
      </RootProviders>,
    );

    expect(screen.getByTestId('default-pref').props.children).toBe('system');
    expect(screen.getByTestId('default-mode').props.children).toBe('light');
    expect(screen.getByTestId('default-canvas').props.children).toBe('#F6F8FB');
    expect(screen.getByTestId('has-services').props.children).toBe('true');
  });

  it('prevents Turkish tab label truncation on 320dp–430dp viewports', () => {
    const savedTab = BEUN_TABS.find((t) => t.name === 'saved')!;
    expect(getTabDisplayLabel(savedTab, 320)).toBe('Kayıtlı');
    expect(getTabDisplayLabel(savedTab, 390)).toBe('Kayıtlı');
    expect(getTabDisplayLabel(savedTab, 430)).toBe('Kayıtlı');
    expect(getTabDisplayLabel(savedTab, 600)).toBe('Kaydedilenler');
  });

  it('renders AdaptiveNavigationRail with all 5 destinations on medium/expanded viewports', async () => {
    jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({
      width: 840,
      height: 1024,
      scale: 2,
      fontScale: 1,
    });
    const onSelectTab = jest.fn();

    await render(
      <ThemeProvider initialPreference="light">
        <AdaptiveNavigationRail activeTab="home" onSelectTab={onSelectTab} />
      </ThemeProvider>,
    );

    for (const tab of BEUN_TABS) {
      expect(screen.getByTestId(`rail-item-${tab.name}`)).toBeTruthy();
    }

    await fireEvent.press(screen.getByTestId('rail-item-explore'));
    expect(onSelectTab).toHaveBeenCalledWith('explore');
  });

  it('renders the official brand seal in dark mode and keeps Screen/TextField clean', async () => {
    await render(
      <ThemeProvider initialPreference="dark">
        <Screen testID="adaptive-screen" maxWidth="reading">
          <BrandLogo variant="wordmark" testID="dark-wordmark" />
          <TextField label="E-posta" placeholder="ornek@beun.edu.tr" />
        </Screen>
      </ThemeProvider>,
    );

    expect(screen.getByTestId('dark-wordmark')).toBeTruthy();
    expect(screen.queryByTestId('dark-wordmark-pill')).toBeNull();
    expect(screen.getByTestId('adaptive-screen')).toBeTruthy();
  });

  it('handles short landscape phones (844x390) without wide sidebar or two-pane cramping', () => {
    const landscapePhone = getAdaptiveLayoutMetrics(844, 390, 1);
    expect(landscapePhone.sizeClass).toBe('expanded');
    expect(landscapePhone.isShortLandscape).toBe(true);
    expect(landscapePhone.navigationMode).toBe('rail');
    expect(landscapePhone.supportsTwoPane).toBe(false);
    expect(landscapePhone.quizMaxWidth).toBe(720);

    const wideTablet = getAdaptiveLayoutMetrics(1366, 1024, 1);
    expect(wideTablet.sizeClass).toBe('large');
    expect(wideTablet.isShortLandscape).toBe(false);
    expect(wideTablet.supportsTwoPane).toBe(true);
    expect(wideTablet.gutter).toBe(32);
  });

  it('switches AdaptiveSplitView between single-pane (500x750) and two-pane (900x750) and back cleanly', async () => {
    const prevWindow = Dimensions.get('window');

    try {
      await act(async () => {
        Dimensions.set({ window: { width: 500, height: 750, scale: 2, fontScale: 1 } });
      });

      await render(
        <ThemeProvider initialPreference="light">
          <AdaptiveSplitView
            testID="split-probe"
            master={<RNText>Liste Paneli</RNText>}
            detail={<RNText>Detay Paneli</RNText>}
          />
        </ThemeProvider>,
      );

      expect(screen.getByText('Liste Paneli')).toBeTruthy();
      expect(screen.queryByTestId('split-probe-detail')).toBeNull();

      // Resize 500x750 -> 900x750 (Expanded two-pane)
      await act(async () => {
        Dimensions.set({ window: { width: 900, height: 750, scale: 2, fontScale: 1 } });
      });

      expect(screen.getByTestId('split-probe-master')).toBeTruthy();
      expect(screen.getByTestId('split-probe-detail')).toBeTruthy();
      expect(screen.getByText('Liste Paneli')).toBeTruthy();
      expect(screen.getByText('Detay Paneli')).toBeTruthy();

      // Resize 900x750 -> 500x750 (Back to single-pane)
      await act(async () => {
        Dimensions.set({ window: { width: 500, height: 750, scale: 2, fontScale: 1 } });
      });

      expect(screen.queryByTestId('split-probe-detail')).toBeNull();
      expect(screen.getByText('Liste Paneli')).toBeTruthy();
    } finally {
      await act(async () => {
        Dimensions.set({ window: prevWindow });
      });
    }
  });
});
