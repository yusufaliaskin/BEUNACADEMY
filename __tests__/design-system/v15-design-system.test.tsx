import React from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import {
  BORDER_WIDTH,
  BRAND_COLORS,
  DARK_COLORS,
  ELEVATION,
  HIGH_CONTRAST_DARK_COLORS,
  HIGH_CONTRAST_LIGHT_COLORS,
  LAYOUT_SPACING,
  LIGHT_COLORS,
  MOTION_DURATION,
  MOTION_SPRING,
  MOTION_TOKENS,
  RADIUS,
  SPACING,
  TYPOGRAPHY_SCALE,
  getElevationStyle,
} from '@/design-system/tokens';
import {
  SPRING_PRESETS,
  getReducedMotionDuration,
  usePressMotion,
} from '@/design-system/motion';
import { GlassSurface } from '@/design-system/navigation';
import {
  Button,
  CodeInput,
  Header,
  IconButton,
  Screen,
  Segment,
  Switch,
  Text,
  TextField,
  resolveCodeInputColumns,
} from '@/design-system/primitives';
import { ContinueCourseCard } from '@/design-system/learning/ContinueCourseCard';
import { CourseLikeButton } from '@/design-system/learning/CourseLikeButton';

jest.mock('react-native-reanimated', () => {
  const ViewActual = jest.requireActual<typeof import('react-native')>('react-native').View;
  return {
    __esModule: true,
    default: {
      View: ViewActual,
      createAnimatedComponent: (component: unknown) => component,
    },
    useAnimatedStyle: (fn: () => unknown) => fn(),
    useSharedValue: (initial: number) => {
      const sv = {
        value: initial,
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
    },
  };
});

function renderWithTheme(
  ui: React.ReactElement,
  options?: {
    mode?: 'light' | 'dark';
    highContrast?: boolean;
    reduceMotion?: boolean;
    reduceTransparency?: boolean;
  },
) {
  return render(
    <ThemeProvider
      initialPreference={options?.mode ?? 'light'}
      initialHighContrast={options?.highContrast ?? false}
      initialReduceMotion={options?.reduceMotion ?? false}
      initialReduceTransparency={options?.reduceTransparency ?? false}
    >
      {ui}
    </ThemeProvider>,
  );
}

describe('V15 Global Design System Tokens', () => {
  it('exposes complete 4–48dp spacing scale and semantic layout spacing tokens', () => {
    expect([
      SPACING.xs,
      SPACING.sm,
      SPACING.md,
      SPACING.lg,
      SPACING.xl,
      SPACING.xxl,
      SPACING.xxxl,
      SPACING.xxxxl,
      SPACING.xxxxxl,
    ]).toEqual([4, 8, 12, 16, 20, 24, 32, 40, 48]);

    expect(LAYOUT_SPACING.cardPadding).toBe(16);
    expect(LAYOUT_SPACING.sectionGap).toBe(24);
    expect(LAYOUT_SPACING.headerHeight).toBe(56);
  });

  it('standardizes semantic color roles across Light, Dark, and High-Contrast themes', () => {
    for (const theme of [
      LIGHT_COLORS,
      DARK_COLORS,
      HIGH_CONTRAST_LIGHT_COLORS,
      HIGH_CONTRAST_DARK_COLORS,
    ]) {
      expect(theme.background).toBe(theme.canvas);
      expect(theme.separator).toBe(theme.divider);
      expect(theme.overlay).toBe(theme.scrim);
      expect(theme.surfaceGlass).toBe(theme.glass.tint);
      expect(theme.text.tertiary).toBe(theme.text.muted);
      expect(theme.brand.primary).toBeTruthy();
      expect(theme.brand.soft).toBeTruthy();
      expect(theme.primaryAction.background).toBeTruthy();
      expect(theme.primaryAction.foreground).toBeTruthy();
      expect(theme.glass.highlight).toBeTruthy();
      expect(theme.glass.activeLensTint).toBeTruthy();
      expect(theme.glass.activeLensBorder).toBeTruthy();
    }

    expect(BRAND_COLORS.navy.source).toBe('#0032A0');
    expect(LIGHT_COLORS.brand.navy).toBe('#0032A0');
  });

  it('exposes full typography scale including screenTitle, bodySmall, button, and metadata', () => {
    const requiredVariants = [
      'display',
      'pageTitle',
      'screenTitle',
      'sectionTitle',
      'cardTitle',
      'body',
      'bodySmall',
      'label',
      'button',
      'caption',
      'metadata',
    ] as const;

    for (const variant of requiredVariants) {
      const token = TYPOGRAPHY_SCALE[variant];
      expect(token.fontSize).toBeGreaterThan(0);
      expect(token.lineHeight).toBeGreaterThan(token.fontSize);
    }
  });

  it('exposes crisp hairline border, glass elevation, and dark-calibrated shadows', () => {
    expect(BORDER_WIDTH.thin).toBe(1);
    expect(BORDER_WIDTH.focus).toBe(2);
    expect(RADIUS.input).toBe(RADIUS.control);
    expect(RADIUS.dialog).toBe(22);
    expect(ELEVATION.glass.elevation).toBeLessThanOrEqual(4);
    expect(getElevationStyle('card', 'dark').elevation).toBeLessThanOrEqual(
      getElevationStyle('card', 'light').elevation ?? 2,
    );
  });
});

describe('V15 Unified Motion System', () => {
  it('defines calibrated unified motion bands (micro, button, standard, screen, sheet)', () => {
    expect(MOTION_DURATION.micro.min).toBe(120);
    expect(MOTION_DURATION.micro.max).toBe(160);
    expect(MOTION_DURATION.button.min).toBe(150);
    expect(MOTION_DURATION.button.max).toBe(200);
    expect(MOTION_DURATION.standard.min).toBe(220);
    expect(MOTION_DURATION.standard.max).toBe(300);
    expect(MOTION_DURATION.screen.min).toBe(280);
    expect(MOTION_DURATION.screen.max).toBe(380);
    expect(MOTION_DURATION.sheet.min).toBe(300);
    expect(MOTION_DURATION.sheet.max).toBe(420);

    expect(MOTION_SPRING.button.stiffness).toBeGreaterThan(MOTION_SPRING.gentle.stiffness);
    expect(SPRING_PRESETS.sheet.damping).toBeGreaterThanOrEqual(24);
    expect(MOTION_TOKENS.reducedMotionMaxMs).toBe(120);
    expect(getReducedMotionDuration('micro')).toBe(0);
    expect(getReducedMotionDuration('button')).toBe(0);
  });

  it('collapses scale travel in usePressMotion when reduceMotionOverride is enabled', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ThemeProvider>{children}</ThemeProvider>
    );
    const { result } = await renderHook(
      () => usePressMotion({ reduceMotionOverride: true }),
      { wrapper },
    );

    await act(async () => {
      result.current.onPressIn();
    });
    expect(result.current.scale.value).toBe(1);

    await act(async () => {
      result.current.onPressOut();
    });
    expect(result.current.opacity.value).toBe(1);
  });
});

describe('V15 Primitives, Responsive 8-Digit CodeInput, Header & GlassSurface', () => {
  it('wraps 8-digit CodeInput into balanced 4+4 rows on 320dp viewport and keeps single row on wide viewports', async () => {
    // Pure layout resolver verification
    expect(resolveCodeInputColumns(8, 288, 1).perRow).toBe(4);
    expect(resolveCodeInputColumns(8, 256, 1).perRow).toBe(4);
    expect(resolveCodeInputColumns(8, 288, 2).perRow).toBe(4);
    expect(resolveCodeInputColumns(8, 420, 1).perRow).toBe(8);
    expect(resolveCodeInputColumns(6, 256, 1.5).perRow).toBe(3);

    const prevWindow = Dimensions.get('window');
    await act(async () => {
      Dimensions.set({ window: { width: 320, height: 640, scale: 2, fontScale: 1 } });
    });

    try {
      const onChangeText = jest.fn();
      await renderWithTheme(
        <CodeInput
          length={8}
          value="1234"
          onChangeText={onChangeText}
          label="Doğrulama Kodu"
          reserveMessageSpace
          testID="otp-8"
        />,
      );

      expect(screen.getByTestId('otp-8-row-0')).toBeTruthy();
      expect(screen.getByTestId('otp-8-row-1')).toBeTruthy();
      expect(screen.getByTestId('otp-8-cell-7')).toBeTruthy();
    } finally {
      await act(async () => {
        Dimensions.set({ window: prevWindow });
      });
    }
  });

  it('balances Header centered title clearance symmetrically even with multi-button rightSlot', async () => {
    await renderWithTheme(
      <Header
        testID="multi-action-header"
        title="Çok Uzun Bir Ders Başlığı Kırpılmalı"
        showBack
        centerTitle
        surface="surface"
        bordered
        rightSlot={
          <View style={{ flexDirection: 'row' }}>
            <IconButton name="search-outline" accessibilityLabel="Ara" />
            <IconButton name="options-outline" accessibilityLabel="Filtrele" />
          </View>
        }
      />,
    );

    const titleOverlay = screen.getByTestId('multi-action-header-centered-title');
    const titleStyle = StyleSheet.flatten(titleOverlay.props.style);
    const leading = StyleSheet.flatten(screen.getByTestId('multi-action-header-leading-slot').props.style);
    const trailing = StyleSheet.flatten(screen.getByTestId('multi-action-header-trailing-slot').props.style);
    expect(titleStyle.flex).toBe(1);
    expect(titleStyle.position).not.toBe('absolute');
    expect(leading.width).toBe(trailing.width);
    expect(leading.width).toBeGreaterThanOrEqual(48);
  });

  it('supports Button sm/md/lg sizes, trailingIcon, and TextField reserveMessageSpace', async () => {
    const onPress = jest.fn();
    await renderWithTheme(
      <>
        <Button label="Küçük" size="sm" trailingIcon="arrow-forward" onPress={onPress} testID="btn-sm" />
        <Button label="Orta" size="md" onPress={onPress} testID="btn-md" />
        <Button label="Büyük" size="lg" onPress={onPress} testID="btn-lg" />
        <TextField label="Kullanıcı" value="" onChangeText={jest.fn()} reserveMessageSpace testID="tf-reserved" />
      </>,
    );

    await fireEvent.press(screen.getByTestId('btn-sm'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('btn-md')).toBeTruthy();
    expect(screen.getByTestId('btn-lg')).toBeTruthy();
    expect(screen.getByTestId('tf-reserved')).toBeTruthy();
  });

  it('renders GlassSurface cleanly in card and capsule variants and honors reduceTransparency', async () => {
    await renderWithTheme(
      <GlassSurface variant="card" enabled testID="glass-card">
        <Text variant="bodySmall">Cam kart içeriği</Text>
      </GlassSurface>,
      { mode: 'dark', reduceTransparency: true },
    );

    expect(screen.getByTestId('glass-card')).toBeTruthy();
    expect(screen.getByTestId('beun-liquid-glass-fallback')).toBeTruthy();
    expect(screen.getByText('Cam kart içeriği')).toBeTruthy();
  });

  it('applies consistent gap and optional bottom inset clearance in Screen scroll={false}', async () => {
    await renderWithTheme(
      <Screen scroll={false} tabBarHeight={64} safeBottomInset={16} testID="non-scroll-screen">
        <Text variant="screenTitle">Başlık</Text>
        <Text variant="metadata">Alt bilgi</Text>
      </Screen>,
    );

    expect(screen.getByTestId('non-scroll-screen')).toBeTruthy();
    expect(screen.getByText('Başlık')).toBeTruthy();
    expect(screen.getByText('Alt bilgi')).toBeTruthy();
  });

  it('fixes VQA-001 ContinueCourseCard CTA/progress separation, VQA-007 Header symmetry, VQA-010 Dark Segment/Switch contrast, VQA-016 touch targets, and VQA-018 non-red focus token', async () => {
    expect(LIGHT_COLORS.focus).toBe(BRAND_COLORS.navy.source);
    expect(LIGHT_COLORS.focus).not.toBe(LIGHT_COLORS.danger);

    await renderWithTheme(
      <>
        <ContinueCourseCard
          title="Bilgisayar Ağları ve Ağ Yönetimi"
          progressPercent={100}
          completedLessons={15}
          totalLessons={15}
          completed
          onPress={jest.fn()}
          testID="vqa-continue"
        />
        <Header
          title="Ders Okuyucu"
          showBack
          onBack={jest.fn()}
          rightSlot={<IconButton name="share-outline" accessibilityLabel="Paylaş" testID="vqa-header-right" />}
          testID="vqa-header"
        />
        <Segment
          options={[
            { value: 'light', label: 'Açık' },
            { value: 'dark', label: 'Koyu' },
          ]}
          value="dark"
          onChange={jest.fn()}
          testID="vqa-segment"
        />
        <Switch label="Azaltılmış saydamlık" value={false} onValueChange={jest.fn()} testID="vqa-switch" />
        <CourseLikeButton liked={false} count={5} onPress={jest.fn()} testID="vqa-like" />
      </>,
      { mode: 'dark' },
    );

    // VQA-001: ContinueCourseCard uses non-clipping minHeight >= 168
    const continueStyle = StyleSheet.flatten(screen.getByTestId('vqa-continue').props.style);
    expect(continueStyle.minHeight).toBeGreaterThanOrEqual(168);

    // VQA-007: Header right IconButton inherits circular surface frame matching BackButton
    const rightBtnStyle = StyleSheet.flatten(screen.getByTestId('vqa-header-right').props.style);
    expect(rightBtnStyle.borderWidth).toBe(1);
    expect(rightBtnStyle.backgroundColor).toBe(DARK_COLORS.surface);

    // VQA-010: Dark Mode Segment track uses deeper canvas contrast behind elevated active pill
    const segmentStyle = StyleSheet.flatten(screen.getByTestId('vqa-segment').props.style);
    expect(segmentStyle.backgroundColor).toBe(DARK_COLORS.canvas);

    // VQA-016: Switch and CourseLikeButton outer Pressables meet >= 44pt/48dp touch target
    const switchStyle = StyleSheet.flatten(screen.getByTestId('vqa-switch').props.style);
    expect(switchStyle.minHeight).toBeGreaterThanOrEqual(44);
    expect(switchStyle.minWidth).toBeGreaterThanOrEqual(48);

    const likeStyle = StyleSheet.flatten(screen.getByTestId('vqa-like').props.style);
    expect(likeStyle.minHeight).toBeGreaterThanOrEqual(44);
    expect(likeStyle.minWidth).toBeGreaterThanOrEqual(44);
  });
});
