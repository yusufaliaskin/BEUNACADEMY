import {
  BRAND_COLORS,
  LIGHT_COLORS,
  DARK_COLORS,
  HIGH_CONTRAST_LIGHT_COLORS,
  HIGH_CONTRAST_DARK_COLORS,
  getThemeColors,
  TYPOGRAPHY_SCALE,
  SPACING,
  FIGMA_REFERENCE,
  MIN_TOUCH_TARGET,
  getHorizontalPadding,
  RADIUS,
  ELEVATION,
  Z_INDEX,
  MOTION_DURATION,
  MOTION_EASING,
} from '@/design-system/tokens';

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
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('F1 Design Tokens — Brand Provenance & Zero AXON Purple Audit', () => {
  it('locks official BEÜN source HEX values from brand-source.md', () => {
    expect(BRAND_COLORS.red.source).toBe('#E30A17');
    expect(BRAND_COLORS.turquoise.source).toBe('#00AEC7');
    expect(BRAND_COLORS.turquoise.svgStop).toBe('#00B1D8');
    expect(BRAND_COLORS.navy.source).toBe('#0032A0');
    expect(BRAND_COLORS.blue.source).toBe('#0047BB');
    expect(BRAND_COLORS.white.source).toBe('#FFFFFF');
  });

  it('contains zero AXON purple or lavender hexes across all themes', () => {
    const forbiddenPurples = [
      '#7C3AED',
      '#8B5CF6',
      '#6D28D9',
      '#A78BFA',
      '#C4B5FD',
      '#9333EA',
      '#A855F7',
      '#5B21B6',
      '#EDE9FE',
    ];
    const serialized = JSON.stringify({
      BRAND_COLORS,
      LIGHT_COLORS,
      DARK_COLORS,
      HIGH_CONTRAST_LIGHT_COLORS,
      HIGH_CONTRAST_DARK_COLORS,
    }).toUpperCase();

    for (const purple of forbiddenPurples) {
      expect(serialized).not.toContain(purple);
    }
  });
});

describe('F1 Design Tokens — WCAG 2.2 AA Contrast Matrix', () => {
  const themes = [
    { name: 'light', colors: LIGHT_COLORS, minText: 4.5 },
    { name: 'dark', colors: DARK_COLORS, minText: 4.5 },
    { name: 'highContrastLight', colors: HIGH_CONTRAST_LIGHT_COLORS, minText: 7.0 },
    { name: 'highContrastDark', colors: HIGH_CONTRAST_DARK_COLORS, minText: 7.0 },
  ] as const;

  it.each(themes)('$name theme passes WCAG contrast for text, accents, status, and focus', ({ colors, minText }) => {
    // Primary text on all major surfaces
    for (const bg of [colors.canvas, colors.surface, colors.surfaceElevated, colors.surfaceMuted]) {
      expect(contrastRatio(colors.text.primary, bg)).toBeGreaterThanOrEqual(minText);
      expect(contrastRatio(colors.text.secondary, bg)).toBeGreaterThanOrEqual(4.5);
    }

    // Muted text on canvas and surface
    expect(contrastRatio(colors.text.muted, colors.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.text.muted, colors.surface)).toBeGreaterThanOrEqual(4.5);

    // Primary accent button text
    expect(contrastRatio(colors.accent.onPrimary, colors.accent.primary)).toBeGreaterThanOrEqual(4.5);

    // Accent & focus indicators on canvas & surface (>= 3:1 UI component contrast)
    expect(contrastRatio(colors.accent.primary, colors.canvas)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(colors.accent.primary, colors.surface)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(colors.focus, colors.canvas)).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio(colors.focus, colors.surface)).toBeGreaterThanOrEqual(3.0);

    // Semantic statuses on canvas & surface
    for (const statusColor of [colors.success, colors.warning, colors.danger, colors.info]) {
      expect(contrastRatio(statusColor, colors.canvas)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(statusColor, colors.surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('resolves theme colors via getThemeColors for mode + highContrast combinations', () => {
    expect(getThemeColors('light', false)).toEqual(LIGHT_COLORS);
    expect(getThemeColors('dark', false)).toEqual(DARK_COLORS);
    expect(getThemeColors('light', true)).toEqual(HIGH_CONTRAST_LIGHT_COLORS);
    expect(getThemeColors('dark', true)).toEqual(HIGH_CONTRAST_DARK_COLORS);
  });
});

describe('F1 Design Tokens — Spacing, Responsive Layout, Typography & Motion', () => {
  it('enforces Light canvas-vs-surface separation (#F6F8FB canvas, #FFFFFF surface, #EEF2F7 muted, #171A1C ink, #0032A0 corporate blue)', () => {
    expect(LIGHT_COLORS.canvas).toBe('#F6F8FB');
    expect(LIGHT_COLORS.surface).toBe('#FFFFFF');
    expect(LIGHT_COLORS.surfaceMuted).toBe('#EEF2F7');
    expect(LIGHT_COLORS.text.primary).toBe('#171A1C');
    expect(LIGHT_COLORS.divider).toBe('#E5E9F0');
    expect(LIGHT_COLORS.border.subtle).toBe('#DDE3EC');
    expect(LIGHT_COLORS.accent.primary).toBe('#0032A0');
    expect(LIGHT_COLORS.primaryAction.background).toBe('#0032A0');
  });

  it('computes responsive horizontal padding for 320/360/375/390/430/600/840dp viewports', () => {
    expect(getHorizontalPadding(320)).toBe(16);
    expect(getHorizontalPadding(359)).toBe(16);
    expect(getHorizontalPadding(360)).toBe(16);
    expect(getHorizontalPadding(374)).toBe(16);
    expect(getHorizontalPadding(375)).toBe(20);
    expect(getHorizontalPadding(390)).toBe(20);
    expect(getHorizontalPadding(430)).toBe(20);
    expect(getHorizontalPadding(600)).toBe(24);
    expect(getHorizontalPadding(840)).toBe(32);
  });

  it('defines 4dp spacing scale and Figma reference dimensions', () => {
    expect(SPACING.xs).toBe(4);
    expect(SPACING.sm).toBe(8);
    expect(SPACING.md).toBe(12);
    expect(SPACING.lg).toBe(16);
    expect(SPACING.xl).toBe(20);
    expect(SPACING.xxl).toBe(24);
    expect(SPACING.xxxl).toBe(32);

    expect(FIGMA_REFERENCE.baseWidth).toBe(375);
    expect(FIGMA_REFERENCE.horizontalMargin).toBe(20);
    expect(FIGMA_REFERENCE.controlBar).toEqual({ width: 335, height: 52 });
    expect(FIGMA_REFERENCE.continueCard).toEqual({ width: 335, height: 150 });
    expect(FIGMA_REFERENCE.railCourseCard).toEqual({ width: 240, height: 230 });
  });

  it('enforces platform minimum touch targets (44pt iOS / 48dp Android)', () => {
    expect(MIN_TOUCH_TARGET.ios).toBe(44);
    expect(MIN_TOUCH_TARGET.android).toBe(48);
  });

  it('defines complete typography scale without bundled SF Pro files', () => {
    const keys = ['display', 'pageTitle', 'sectionTitle', 'cardTitle', 'body', 'label', 'caption'] as const;
    for (const key of keys) {
      expect(TYPOGRAPHY_SCALE[key].fontSize).toBeGreaterThan(0);
      expect(TYPOGRAPHY_SCALE[key].lineHeight).toBeGreaterThan(TYPOGRAPHY_SCALE[key].fontSize);
    }
    expect(JSON.stringify(TYPOGRAPHY_SCALE)).not.toContain('.ttf');
    expect(JSON.stringify(TYPOGRAPHY_SCALE)).not.toContain('.otf');
  });

  it('exports radius, elevation, zIndex, and motion tokens for F2', () => {
    expect(RADIUS.pill).toBe(9999);
    expect(RADIUS.card).toBe(20);
    expect(ELEVATION.card.shadowOpacity).toBeLessThanOrEqual(0.12);
    expect(Z_INDEX.toast).toBeGreaterThan(Z_INDEX.modal);
    expect(Z_INDEX.modal).toBeGreaterThan(Z_INDEX.floatingNav);
    expect(MOTION_DURATION.press.min).toBe(90);
    expect(MOTION_DURATION.press.max).toBe(160);
    expect(MOTION_EASING.standard).toHaveLength(4);
  });
});
