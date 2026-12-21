import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import {
  BRAND_COLORS,
  DARK_COLORS,
  HIGH_CONTRAST_DARK_COLORS,
  HIGH_CONTRAST_LIGHT_COLORS,
  LIGHT_COLORS,
} from '@/design-system/tokens';
import { Button } from '@/design-system/primitives';
import { CategoryCard, ContinueCourseCard } from '@/design-system/learning';
import { CourseLikeButton } from '@/design-system/learning/CourseLikeButton';

jest.mock('react-native-reanimated', () => {
  const ViewActual = jest.requireActual<typeof import('react-native')>('react-native').View;
  const ImageActual = jest.requireActual<typeof import('react-native')>('react-native').Image;
  return {
    __esModule: true,
    default: {
      View: ViewActual,
      Image: ImageActual,
      createAnimatedComponent: (component: unknown) => component,
    },
    useAnimatedStyle: (fn: () => unknown) => fn(),
    useSharedValue: (initial: number) => ({ value: initial, set: jest.fn() }),
    useReducedMotion: () => false,
    withTiming: (value: number) => value,
    withSpring: (value: number) => value,
    withSequence: (...values: number[]) => values[values.length - 1] ?? 1,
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

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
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

function isBlueDominant(hex: string): boolean {
  const [r, , b] = hexToRgb(hex);
  return b > r && b >= 140;
}

function isRedDominant(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  return r > g + 40 && r > b + 40;
}

const LEGACY_RED_ACCENTS = ['#B51224', '#C8102E', '#C81E32', '#FF606C', '#8F0F1D', '#E40A16'];

describe('P1-THEME Canonical BEÜN Corporate Blue (#0032A0) Token Contract', () => {
  it('sets Light primary accent, action, focus, and active lens tokens to corporate blue #0032A0 (never legacy red)', () => {
    expect(LIGHT_COLORS.brand.primary).toBe('#0032A0');
    expect(LIGHT_COLORS.accent.primary).toBe('#0032A0');
    expect(LIGHT_COLORS.accent.fill).toBe('#0032A0');
    expect(LIGHT_COLORS.primaryAction.background).toBe('#0032A0');
    expect(LIGHT_COLORS.primaryAction.border).toBe('#0032A0');
    expect(LIGHT_COLORS.focus).toBe('#0032A0');

    for (const forbidden of LEGACY_RED_ACCENTS) {
      expect(LIGHT_COLORS.accent.primary.toUpperCase()).not.toBe(forbidden);
      expect(LIGHT_COLORS.primaryAction.background.toUpperCase()).not.toBe(forbidden);
    }

    expect(LIGHT_COLORS.glass.activeLensTint).toContain('0,50,160');
    expect(LIGHT_COLORS.glass.activeLensBorder).toContain('0,50,160');
    expect(LIGHT_COLORS.glass.activeLensTint).not.toContain('181,18,36');
    expect(LIGHT_COLORS.glass.activeLensBorder).not.toContain('181,18,36');
  });

  it('sets Dark accent & primary action tokens to WCAG-AA corporate blue (never legacy red #FF606C / #C81E32)', () => {
    expect(isBlueDominant(DARK_COLORS.accent.primary)).toBe(true);
    expect(isBlueDominant(DARK_COLORS.primaryAction.background)).toBe(true);
    expect(isBlueDominant(DARK_COLORS.brand.primary)).toBe(true);

    for (const forbidden of LEGACY_RED_ACCENTS) {
      expect(DARK_COLORS.accent.primary.toUpperCase()).not.toBe(forbidden);
      expect(DARK_COLORS.primaryAction.background.toUpperCase()).not.toBe(forbidden);
    }

    expect(contrastRatio(DARK_COLORS.accent.primary, DARK_COLORS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DARK_COLORS.accent.primary, DARK_COLORS.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DARK_COLORS.accent.primary, DARK_COLORS.glass.fallback)).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(DARK_COLORS.primaryAction.foreground, DARK_COLORS.primaryAction.background),
    ).toBeGreaterThanOrEqual(4.5);
    expect(DARK_COLORS.glass.activeLensTint).not.toContain('255,96,108');
  });

  it('keeps High-Contrast Light & Dark primary accents corporate blue with >= 7:1 contrast', () => {
    expect(HIGH_CONTRAST_LIGHT_COLORS.accent.primary).toBe(BRAND_COLORS.navy.source);
    expect(HIGH_CONTRAST_LIGHT_COLORS.primaryAction.background).toBe(BRAND_COLORS.navy.source);
    expect(
      contrastRatio(HIGH_CONTRAST_LIGHT_COLORS.accent.primary, HIGH_CONTRAST_LIGHT_COLORS.surface),
    ).toBeGreaterThanOrEqual(7.0);

    expect(isBlueDominant(HIGH_CONTRAST_DARK_COLORS.accent.primary)).toBe(true);
    expect(isBlueDominant(HIGH_CONTRAST_DARK_COLORS.primaryAction.background)).toBe(true);
    expect(
      contrastRatio(HIGH_CONTRAST_DARK_COLORS.accent.primary, HIGH_CONTRAST_DARK_COLORS.surface),
    ).toBeGreaterThanOrEqual(7.0);
  });

  it('preserves semantic danger as distinct red and never equal to accent.primary or primaryAction.background', () => {
    for (const theme of [
      LIGHT_COLORS,
      DARK_COLORS,
      HIGH_CONTRAST_LIGHT_COLORS,
      HIGH_CONTRAST_DARK_COLORS,
    ]) {
      expect(isRedDominant(theme.danger)).toBe(true);
      expect(theme.danger.toUpperCase()).not.toBe(theme.accent.primary.toUpperCase());
      expect(theme.danger.toUpperCase()).not.toBe(theme.primaryAction.background.toUpperCase());
      expect(theme.brand.red.toUpperCase()).not.toBe(theme.danger.toUpperCase());
    }
    expect(contrastRatio(DARK_COLORS.brand.red, DARK_COLORS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(DARK_COLORS.brand.red, DARK_COLORS.canvas)).toBeGreaterThanOrEqual(4.5);
  });

  it('separates Light canvas from pure white card/tab-bar surface while preserving WCAG AA contrast', () => {
    expect(LIGHT_COLORS.surface).toBe('#FFFFFF');
    expect(LIGHT_COLORS.glass.fallback).toBe('#FFFFFF');
    expect(LIGHT_COLORS.canvas).not.toBe(LIGHT_COLORS.surface);
    expect(LIGHT_COLORS.background).toBe(LIGHT_COLORS.canvas);

    expect(contrastRatio(LIGHT_COLORS.text.primary, LIGHT_COLORS.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(LIGHT_COLORS.text.secondary, LIGHT_COLORS.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(LIGHT_COLORS.text.muted, LIGHT_COLORS.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(LIGHT_COLORS.accent.primary, LIGHT_COLORS.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(LIGHT_COLORS.danger, LIGHT_COLORS.canvas)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps supporting text and focus visible across standard theme surfaces', () => {
    for (const theme of [LIGHT_COLORS, DARK_COLORS]) {
      for (const surface of [theme.canvas, theme.surface, theme.surfaceElevated, theme.surfaceMuted]) {
        for (const text of [theme.text.primary, theme.text.secondary, theme.text.muted]) {
          expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrastRatio(theme.focus, surface)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('renders primary Button, ContinueCourseCard, CategoryCard, and CourseLikeButton without legacy red accents', async () => {
    await render(
      <ThemeProvider initialPreference="light">
        <Button label="Giriş Yap" variant="primary" testID="primary-cta" onPress={jest.fn()} />
        <ContinueCourseCard
          title="Python Programlama"
          lessonTitle="Değişkenler"
          progressPercent={30}
          completedLessons={3}
          totalLessons={10}
          onPress={jest.fn()}
          testID="continue-blue"
        />
        <CategoryCard title="Web Geliştirme" onPress={jest.fn()} testID="category-web" />
        <CourseLikeButton liked count={4} onPress={jest.fn()} testID="like-blue" />
      </ThemeProvider>,
    );

    const primaryBtnStyle = StyleSheet.flatten(screen.getByTestId('primary-cta').props.style);
    expect(primaryBtnStyle.backgroundColor).toBe('#0032A0');

    const serialized = JSON.stringify(screen.toJSON()).toUpperCase();
    for (const forbidden of LEGACY_RED_ACCENTS) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(serialized).not.toContain(LIGHT_COLORS.dangerSubtle.toUpperCase());
    expect(serialized).not.toContain(LIGHT_COLORS.brand.redSoft.toUpperCase());
  });
});
