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
  canvas: '#FFFFFF',
  background: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceGlass: 'rgba(255,255,255,0.84)',
  surfaceMuted: '#F6F7F8',
  text: {
    primary: '#171A1C',
    secondary: '#667085',
    tertiary: '#5E6B7D',
    muted: '#5E6B7D',
    inverse: '#FFFFFF',
  },
  brand: {
    primary: BRAND_COLORS.navy.source,
    soft: '#EEF3FF',
    navy: BRAND_COLORS.navy.source,
    navySoft: '#EEF3FF',
    red: '#B51224',
    redSoft: '#FDEEF0',
  },
  primaryAction: {
    background: '#B51224',
    foreground: '#FFFFFF',
    pressed: '#940E1D',
    border: '#B51224',
  },
  accent: {
    primary: '#B51224',
    onPrimary: '#FFFFFF',
    fill: '#B51224',
    onFill: '#FFFFFF',
    secondary: BRAND_COLORS.navy.source,
    brandHighlight: '#E40A16',
    subtle: '#EEF3FF',
  },
  border: {
    hairline: '#E5E7EA',
    subtle: '#E5E7EA',
    strong: '#CBD5E1',
  },
  divider: '#E5E7EA',
  separator: '#E5E7EA',
  focus: BRAND_COLORS.navy.source,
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
    tint: 'rgba(255,255,255,0.84)',
    edge: 'rgba(15,23,42,0.10)',
    highlight: 'rgba(255,255,255,0.82)',
    fallback: '#FFFFFF',
    activeLensTint: 'rgba(181,18,36,0.09)',
    activeLensBorder: 'rgba(181,18,36,0.16)',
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
    secondary: '#A3B1C6',
    tertiary: '#8897AD',
    muted: '#8897AD',
    inverse: '#06131A',
  },
  brand: {
    primary: '#93B4FF',
    soft: '#1A2033',
    navy: '#93B4FF',
    navySoft: '#1A2033',
    red: '#FF606C',
    redSoft: '#32161A',
  },
  primaryAction: {
    background: '#C81E32',
    foreground: '#FFFFFF',
    pressed: '#A61829',
    border: '#FF606C',
  },
  accent: {
    primary: '#FF606C',
    onPrimary: '#1A090B',
    fill: '#C81E32',
    onFill: '#FFFFFF',
    secondary: '#93B4FF',
    brandHighlight: '#FF7B86',
    subtle: '#1A2033',
  },
  border: {
    hairline: '#232F42',
    subtle: '#232F42',
    strong: '#334155',
  },
  divider: '#232F42',
  separator: '#232F42',
  focus: '#93B4FF',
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
    activeLensTint: 'rgba(255,96,108,0.16)',
    activeLensBorder: 'rgba(255,123,134,0.28)',
  },
  scrim: 'rgba(0,0,0,0.52)',
  overlay: 'rgba(0,0,0,0.52)',
};

export const HIGH_CONTRAST_LIGHT_COLORS: ThemeColors = {
  ...LIGHT_COLORS,
  highContrast: true,
  canvas: '#FFFFFF',
  background: '#FFFFFF',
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
    background: '#8F0F1D',
    foreground: '#FFFFFF',
    pressed: '#6E0A15',
    border: '#0F172A',
  },
  accent: {
    primary: '#8F0F1D',
    onPrimary: '#FFFFFF',
    fill: '#8F0F1D',
    onFill: '#FFFFFF',
    secondary: '#0032A0',
    brandHighlight: '#B8000B',
    subtle: '#FDEEF0',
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
  info: '#0032A0',
  glass: {
    tint: '#FFFFFF',
    edge: '#0F172A',
    highlight: '#FFFFFF',
    fallback: '#FFFFFF',
    activeLensTint: '#FDEEF0',
    activeLensBorder: '#8F0F1D',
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
    red: '#FF6B74',
    redSoft: '#3D0F16',
  },
  primaryAction: {
    background: '#33E1FA',
    foreground: '#000000',
    pressed: '#0EC7E2',
    border: '#FFFFFF',
  },
  accent: {
    primary: '#33E1FA',
    onPrimary: '#000000',
    fill: '#33E1FA',
    onFill: '#000000',
    secondary: '#93C5FD',
    brandHighlight: '#FF6B74',
    subtle: '#0A3642',
  },
  border: {
    hairline: '#64748B',
    subtle: '#64748B',
    strong: '#CBD5E1',
  },
  divider: '#64748B',
  separator: '#64748B',
  focus: '#33E1FA',
  success: '#6EE7B7',
  warning: '#FDE047',
  danger: '#FCA5A5',
  info: '#93C5FD',
  glass: {
    tint: '#0A0E14',
    edge: '#CBD5E1',
    highlight: '#CBD5E1',
    fallback: '#0A0E14',
    activeLensTint: '#0A3642',
    activeLensBorder: '#33E1FA',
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
