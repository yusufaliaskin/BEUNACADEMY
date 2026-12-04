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
  readonly surface: string;
  readonly surfaceElevated: string;
  readonly surfaceMuted: string;
  readonly text: {
    readonly primary: string;
    readonly secondary: string;
    readonly muted: string;
    readonly inverse: string;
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
    readonly subtle: string;
    readonly strong: string;
  };
  readonly divider: string;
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
    readonly fallback: string;
  };
  readonly scrim: string;
}

export const LIGHT_COLORS: ThemeColors = {
  mode: 'light',
  highContrast: false,
  canvas: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#F6F7F8',
  text: {
    primary: '#171A1C',
    secondary: '#667085',
    muted: '#5E6B7D',
    inverse: '#FFFFFF',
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
    subtle: '#E5E7EA',
    strong: '#CBD5E1',
  },
  divider: '#E5E7EA',
  focus: '#B51224',
  disabled: {
    background: '#E2E8F0',
    text: '#64748B',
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
    tint: 'rgba(255,255,255,0.82)',
    edge: 'rgba(181,18,36,0.16)',
    fallback: '#FFFFFF',
  },
  scrim: 'rgba(17,24,39,0.14)',
};

export const DARK_COLORS: ThemeColors = {
  mode: 'dark',
  highContrast: false,
  canvas: '#0B0F17',
  surface: '#131A26',
  surfaceElevated: '#1C2536',
  surfaceMuted: '#172030',
  text: {
    primary: '#F3F6FA',
    secondary: '#A3B1C6',
    muted: '#8897AD',
    inverse: '#06131A',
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
    subtle: '#232F42',
    strong: '#334155',
  },
  divider: '#232F42',
  focus: '#93B4FF',
  disabled: {
    background: '#1E293B',
    text: '#64748B',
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
    edge: 'rgba(255,90,102,0.24)',
    fallback: '#131A26',
  },
  scrim: 'rgba(0,0,0,0.45)',
};

export const HIGH_CONTRAST_LIGHT_COLORS: ThemeColors = {
  ...LIGHT_COLORS,
  highContrast: true,
  canvas: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceElevated: '#F8FAFC',
  surfaceMuted: '#E2E8F0',
  text: {
    primary: '#000000',
    secondary: '#1E293B',
    muted: '#334155',
    inverse: '#FFFFFF',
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
    subtle: '#475569',
    strong: '#0F172A',
  },
  divider: '#475569',
  focus: '#8F0F1D',
  success: '#115730',
  warning: '#923600',
  danger: '#991B1B',
  info: '#0032A0',
  glass: {
    tint: '#FFFFFF',
    edge: '#0F172A',
    fallback: '#FFFFFF',
  },
};

export const HIGH_CONTRAST_DARK_COLORS: ThemeColors = {
  ...DARK_COLORS,
  highContrast: true,
  canvas: '#000000',
  surface: '#0A0E14',
  surfaceElevated: '#141B24',
  surfaceMuted: '#1B2432',
  text: {
    primary: '#FFFFFF',
    secondary: '#E2E8F0',
    muted: '#CBD5E1',
    inverse: '#000000',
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
    subtle: '#64748B',
    strong: '#CBD5E1',
  },
  divider: '#64748B',
  focus: '#33E1FA',
  success: '#6EE7B7',
  warning: '#FDE047',
  danger: '#FCA5A5',
  info: '#93C5FD',
  glass: {
    tint: '#0A0E14',
    edge: '#CBD5E1',
    fallback: '#0A0E14',
  },
};

export function getThemeColors(mode: 'light' | 'dark', highContrast: boolean): ThemeColors {
  if (mode === 'dark') {
    return highContrast ? HIGH_CONTRAST_DARK_COLORS : DARK_COLORS;
  }
  return highContrast ? HIGH_CONTRAST_LIGHT_COLORS : LIGHT_COLORS;
}
