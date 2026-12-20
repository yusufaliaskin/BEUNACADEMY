import type { SFSymbol } from 'sf-symbols-typescript';
import type { IconName } from '@/design-system/primitives';

export type BeunTabName = 'home' | 'explore' | 'my-learning' | 'saved' | 'search';

export interface BeunTabDefinition {
  readonly name: BeunTabName;
  readonly label: string;
  readonly compactLabel: string;
  /** Shortest unambiguous label used only inside the 5-tab capsule below 340dp. */
  readonly narrowLabel: string;
  readonly accessibilityLabel: string;
  readonly icon: {
    readonly default: IconName;
    readonly selected: IconName;
  };
  readonly sfSymbol: {
    readonly default: SFSymbol;
    readonly selected: SFSymbol;
  };
}

/**
 * Locked 5-tab Information Architecture for Beün Academy.
 * Profile, calendar, notifications, and settings live in header / secondary routes.
 */
export const BEUN_TABS: readonly BeunTabDefinition[] = [
  {
    name: 'home',
    label: 'Ana Sayfa',
    compactLabel: 'Ana Sayfa',
    narrowLabel: 'Ana',
    accessibilityLabel: 'Ana Sayfa sekmesi',
    icon: { default: 'home-outline', selected: 'home' },
    sfSymbol: { default: 'house', selected: 'house.fill' },
  },
  {
    name: 'explore',
    label: 'Keşfet',
    compactLabel: 'Keşfet',
    narrowLabel: 'Keşfet',
    accessibilityLabel: 'Keşfet sekmesi',
    icon: { default: 'compass-outline', selected: 'compass-outline' },
    sfSymbol: { default: 'safari', selected: 'safari.fill' },
  },
  {
    name: 'my-learning',
    label: 'Öğrenimim',
    compactLabel: 'Öğrenim',
    narrowLabel: 'Öğrenim',
    accessibilityLabel: 'Öğrenimim sekmesi',
    icon: { default: 'book-outline', selected: 'book' },
    sfSymbol: { default: 'book', selected: 'book.fill' },
  },
  {
    name: 'saved',
    label: 'Kaydedilenler',
    compactLabel: 'Kayıtlı',
    narrowLabel: 'Kayıtlı',
    accessibilityLabel: 'Kaydedilenler sekmesi',
    icon: { default: 'bookmark-outline', selected: 'bookmark' },
    sfSymbol: { default: 'bookmark', selected: 'bookmark.fill' },
  },
  {
    name: 'search',
    label: 'Arama',
    compactLabel: 'Arama',
    narrowLabel: 'Arama',
    accessibilityLabel: 'Arama sekmesi',
    icon: { default: 'search-outline', selected: 'search' },
    sfSymbol: { default: 'magnifyingglass', selected: 'magnifyingglass' },
  },
] as const;

export const COMPACT_TAB_VIEWPORT_BREAKPOINT = 431;
export const NARROW_TAB_VIEWPORT_BREAKPOINT = 340;

/**
 * Keep the full 'Kaydedilenler' label at standard phone widths; use the compact
 * label only where the five-tab capsule would clip (below 380dp).
 */
export function getTabDisplayLabel(tab: BeunTabDefinition, viewportWidth: number): string {
  return viewportWidth < COMPACT_TAB_VIEWPORT_BREAKPOINT ? tab.compactLabel : tab.label;
}

/**
 * Below 340dp the capsule gives each tab ~52dp of label width. 'Ana Sayfa' is the
 * only label that cannot fit there, so narrow widths use `narrowLabel` while
 * accessibility labels stay on the full tab name.
 */
export function getTabNarrowLabel(tab: BeunTabDefinition, viewportWidth: number): string {
  return viewportWidth < NARROW_TAB_VIEWPORT_BREAKPOINT
    ? tab.narrowLabel
    : getTabDisplayLabel(tab, viewportWidth);
}

export interface TabSelectionA11yProps {
  readonly accessibilityState: { readonly selected: boolean };
  /** Explicit web attribute: react-native-web does not derive aria-selected from accessibilityState. */
  readonly 'aria-selected': boolean;
}

/**
 * Selected-state accessibility contract shared by the capsule tab bar and the
 * adaptive navigation rail.
 */
export function getTabSelectionA11yProps(selected: boolean): TabSelectionA11yProps {
  return {
    accessibilityState: { selected },
    'aria-selected': selected,
  };
}
