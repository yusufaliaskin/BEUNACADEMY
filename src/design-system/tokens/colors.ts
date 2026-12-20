/**
 * Official BEÜN corporate source colors (locked from docs/contracts/brand-source.md)
 * and WCAG 2.2 AA / High-Contrast semantic color tokens.
 */

export const BRAND_COLORS = {
  red: {
    source: '#E30A17',
  },
  turquoise: {
    source: '#00AEC7',
    svgStop: '#00B1D8',
  },
  navy: {
    source: '#0032A0',
  },
  blue: {
    source: '#0047BB',
  },
  white: {
    source: '#FFFFFF',
  },
} as const;

export interface ThemeColors {
  readonly mode: 'light' | 'dark';
  readonly highContrast: boolean;
  readonly canvas: string;
  /** Semantic alias for `canvas`. */
  readonly background: string;
  readonly surface: string;
  readonly surfaceElevated: string;
  /** Controlled Apple-style translucent glass surface fill. */
  readonly surfaceGlass: string;
  readonly surfaceMuted: string;
  readonly text: {
    readonly primary: string;
    readonly secondary: string;
    readonly tertiary?: string;
    readonly muted: string;
    readonly inverse: string;
  };
  readonly brand: {
    readonly primary: string;
    readonly soft: string;
    readonly navy: string;
    readonly navySoft: string;
    readonly red: string;
    readonly redSoft: string;
  };
  readonly primaryAction: {
    readonly background: string;
    readonly foreground: string;
    readonly pressed: string;
    readonly border: string;
  };
  readonly accent: {
    readonly primary: string;
    readonly onPrimary: string;
    readonly fill: string;
    readonly onFill: string;
    readonly secondary: string;
    readonly brandHighlight: string;
    readonly subtle: string;
  };
  readonly border: {
    readonly hairline?: string;
    readonly subtle: string;
    readonly strong: string;
  };
  readonly divider: string;
  /** Semantic alias for `divider`. */
  readonly separator: string;
  readonly focus: string;
  /**
   * Progress indicator pair. `track` stays >= 3:1 against card surfaces and `fill`
   * stays >= 3:1 against both the surface and the track in every theme.
   */
  readonly progress: {
    readonly track: string;
    readonly fill: string;
  };
  readonly disabled: {
    readonly background: string;
    readonly text: string;
    readonly border: string;
  };
  readonly success: string;
  readonly successSubtle: string;
  readonly warning: string;
  readonly warningSubtle: string;
  readonly danger: string;
  readonly dangerSubtle: string;
  readonly info: string;
  readonly infoSubtle: string;
  readonly glass: {
    readonly tint: string;
    readonly edge: string;
    readonly highlight: string;
    readonly fallback: string;
    readonly activeLensTint: string;
    readonly activeLensBorder: string;
  };
  readonly scrim: string;
  /** Semantic alias for `scrim`. */
  readonly overlay: string;
}

export const LIGHT_COLORS: ThemeColors = {
  mode: 'light',
  highContrast: false,
  canvas: '#F6F8FB',
  background: '#F6F8FB',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceGlass: 'rgba(255,255,255,0.88)',
  surfaceMuted: '#EEF2F7',
  text: {
    primary: '#171A1C',
    secondary: '#505D70',
    tertiary: '#566275',
    muted: '#566275',
    inverse: '#FFFFFF',
  },
  brand: {
    primary: BRAND_COLORS.navy.source,
    soft: '#EBF1FF',
    navy: BRAND_COLORS.navy.source,
    navySoft: '#EBF1FF',
    red: '#B51224',
    redSoft: '#FDEEF0',
  },
  primaryAction: {
    background: BRAND_COLORS.navy.source,
    foreground: '#FFFFFF',
    pressed: '#00267D',
    border: BRAND_COLORS.navy.source,
  },
  accent: {
    primary: BRAND_COLORS.navy.source,
    onPrimary: '#FFFFFF',
    fill: BRAND_COLORS.navy.source,
    onFill: '#FFFFFF',
    secondary: BRAND_COLORS.blue.source,
    brandHighlight: BRAND_COLORS.red.source,
    subtle: '#EBF1FF',
  },
  border: {
    hairline: 'rgba(15, 23, 42, 0.08)',
    subtle: '#DDE3EC',
    strong: '#A9B6C8',
  },
  divider: '#E5E9F0',
  separator: '#E5E9F0',
  focus: BRAND_COLORS.navy.source,
  progress: {
    track: '#7E8CA0',
    fill: BRAND_COLORS.navy.source,
  },
  disabled: {
    background: '#E2E8F0',
    text: '#475569',
    border: '#CBD5E1',
  },
  success: '#1B7242',
  successSubtle: '#E8F5EE',
  warning: '#B34200',
  warningSubtle: '#FFF3EB',
  danger: '#C81E1E',
  dangerSubtle: '#FDECEC',
  info: BRAND_COLORS.blue.source,
  infoSubtle: '#EBF2FF',
  glass: {
    tint: 'rgba(255,255,255,0.88)',
    edge: 'rgba(15,23,42,0.12)',
    highlight: 'rgba(255,255,255,0.86)',
    fallback: '#FFFFFF',
    activeLensTint: 'rgba(0,50,160,0.10)',
    activeLensBorder: 'rgba(0,50,160,0.18)',
  },
  scrim: 'rgba(15,23,42,0.28)',
  overlay: 'rgba(15,23,42,0.28)',
};

export const DARK_COLORS: ThemeColors = {
  mode: 'dark',
  highContrast: false,
  canvas: '#0B0F17',
  background: '#0B0F17',
  surface: '#131A26',
  surfaceElevated: '#1C2536',
  surfaceGlass: 'rgba(19,26,38,0.82)',
  surfaceMuted: '#172030',
  text: {
    primary: '#F3F6FA',
    secondary: '#B0BDD0',
    tertiary: '#9BAAC0',
    muted: '#9BAAC0',
    inverse: '#06131A',
  },
  brand: {
    primary: '#5B9BFF',
    soft: '#14223D',
    navy: '#5B9BFF',
    navySoft: '#14223D',
    red: '#F87171',
    redSoft: '#32161A',
  },
  primaryAction: {
    background: '#2563EB',
    foreground: '#FFFFFF',
    pressed: '#1D4ED8',
    border: '#5B9BFF',
  },
  accent: {
    primary: '#5B9BFF',
    onPrimary: '#08142B',
    fill: '#2563EB',
    onFill: '#FFFFFF',
    secondary: '#93B4FF',
    brandHighlight: '#FF4D58',
    subtle: '#14223D',
  },
  border: {
    hairline: '#232F42',
    subtle: '#304057',
    strong: '#455773',
  },
  divider: '#232F42',
  separator: '#232F42',
  focus: '#7DB2FF',
  progress: {
    track: '#5A6E96',
    fill: '#A5D0FF',
  },
  disabled: {
    background: '#1E293B',
    text: '#94A3B8',
    border: '#334155',
  },
  success: '#34D399',
  successSubtle: '#0D2B22',
  warning: '#FBBF24',
  warningSubtle: '#2D2109',
  danger: '#F87171',
  dangerSubtle: '#32161A',
  info: '#60A5FA',
  infoSubtle: '#11223B',
  glass: {
    tint: 'rgba(19,26,38,0.82)',
    edge: 'rgba(255,255,255,0.12)',
    highlight: 'rgba(255,255,255,0.16)',
    fallback: '#131A26',
    activeLensTint: 'rgba(91,155,255,0.16)',
    activeLensBorder: 'rgba(91,155,255,0.30)',
  },
  scrim: 'rgba(0,0,0,0.52)',
  overlay: 'rgba(0,0,0,0.52)',
};

export const HIGH_CONTRAST_LIGHT_COLORS: ThemeColors = {
  ...LIGHT_COLORS,
  highContrast: true,
  canvas: '#F6F8FB',
  background: '#F6F8FB',
  surface: '#FFFFFF',
  surfaceElevated: '#F8FAFC',
  surfaceGlass: '#FFFFFF',
  surfaceMuted: '#E2E8F0',
  text: {
    primary: '#000000',
    secondary: '#1E293B',
    tertiary: '#334155',
    muted: '#334155',
    inverse: '#FFFFFF',
  },
  brand: {
    primary: BRAND_COLORS.navy.source,
    soft: '#E6EEFF',
    navy: BRAND_COLORS.navy.source,
    navySoft: '#E6EEFF',
    red: '#8F0F1D',
    redSoft: '#FDEEF0',
  },
  primaryAction: {
    background: BRAND_COLORS.navy.source,
    foreground: '#FFFFFF',
    pressed: '#001F66',
    border: '#0F172A',
  },
  accent: {
    primary: BRAND_COLORS.navy.source,
    onPrimary: '#FFFFFF',
    fill: BRAND_COLORS.navy.source,
    onFill: '#FFFFFF',
    secondary: '#00267D',
    brandHighlight: '#8F0F1D',
    subtle: '#E6EEFF',
  },
  border: {
    hairline: '#475569',
    subtle: '#475569',
    strong: '#0F172A',
  },
  divider: '#475569',
  separator: '#475569',
  focus: BRAND_COLORS.navy.source,
  success: '#115730',
  warning: '#923600',
  danger: '#991B1B',
  info: BRAND_COLORS.navy.source,
  glass: {
    tint: '#FFFFFF',
    edge: '#0F172A',
    highlight: '#FFFFFF',
    fallback: '#FFFFFF',
    activeLensTint: '#E6EEFF',
    activeLensBorder: BRAND_COLORS.navy.source,
  },
  scrim: 'rgba(0,0,0,0.55)',
  overlay: 'rgba(0,0,0,0.55)',
};

export const HIGH_CONTRAST_DARK_COLORS: ThemeColors = {
  ...DARK_COLORS,
  highContrast: true,
  canvas: '#000000',
  background: '#000000',
  surface: '#0A0E14',
  surfaceElevated: '#141B24',
  surfaceGlass: '#0A0E14',
  surfaceMuted: '#1B2432',
  text: {
    primary: '#FFFFFF',
    secondary: '#E2E8F0',
    tertiary: '#CBD5E1',
    muted: '#CBD5E1',
    inverse: '#000000',
  },
  brand: {
    primary: '#93C5FD',
    soft: '#0A2540',
    navy: '#93C5FD',
    navySoft: '#0A2540',
    red: '#FCA5A5',
    redSoft: '#3D0F16',
  },
  primaryAction: {
    background: '#93C5FD',
    foreground: '#000000',
    pressed: '#60A5FA',
    border: '#FFFFFF',
  },
  accent: {
    primary: '#93C5FD',
    onPrimary: '#000000',
    fill: '#93C5FD',
    onFill: '#000000',
    secondary: '#BFDBFE',
    brandHighlight: '#FCA5A5',
    subtle: '#0A2540',
  },
  border: {
    hairline: '#64748B',
    subtle: '#64748B',
    strong: '#CBD5E1',
  },
  divider: '#64748B',
  separator: '#64748B',
  focus: '#93C5FD',
  success: '#6EE7B7',
  warning: '#FDE047',
  danger: '#FCA5A5',
  info: '#93C5FD',
  glass: {
    tint: '#0A0E14',
    edge: '#CBD5E1',
    highlight: '#CBD5E1',
    fallback: '#0A0E14',
    activeLensTint: '#0A2540',
    activeLensBorder: '#93C5FD',
  },
  scrim: 'rgba(0,0,0,0.72)',
  overlay: 'rgba(0,0,0,0.72)',
};

export function getThemeColors(mode: 'light' | 'dark', highContrast: boolean): ThemeColors {
  if (mode === 'dark') {
    return highContrast ? HIGH_CONTRAST_DARK_COLORS : DARK_COLORS;
  }
  return highContrast ? HIGH_CONTRAST_LIGHT_COLORS : LIGHT_COLORS;
}
