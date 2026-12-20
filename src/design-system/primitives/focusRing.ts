import { useState } from 'react';
import { Platform, type ViewStyle } from 'react-native';
import { BORDER_WIDTH } from '@/design-system/tokens';

export interface FocusRingHandlers {
  readonly onFocus: () => void;
  readonly onBlur: () => void;
}

/**
 * Shared keyboard focus ring styling.
 *
 * Web draws an outline in the theme `colors.focus` token (so it never falls back to
 * the browser's untokenized `auto` ring and never shifts layout). Native keeps the
 * repository convention used by IconButton/Button/tab items: a 2dp `colors.focus`
 * border while focused.
 */
export function getFocusRingStyle(
  focusColor: string,
  focused: boolean,
  outlineOffset = 2,
): ViewStyle | undefined {
  if (!focused) return undefined;
  if (Platform.OS === 'web') {
    return {
      outlineStyle: 'solid',
      outlineWidth: BORDER_WIDTH.focus,
      outlineColor: focusColor,
      outlineOffset,
    } as unknown as ViewStyle;
  }
  return { borderColor: focusColor, borderWidth: BORDER_WIDTH.focus };
}

/**
 * Suppresses the browser's untokenized UA focus ring on web when a wrapper element
 * already renders the themed focus ring for the nested pressable.
 */
export const WEB_UA_OUTLINE_SUPPRESSION: ViewStyle | undefined =
  Platform.OS === 'web'
    ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as ViewStyle)
    : undefined;

export function useFocusRing(): { focused: boolean; focusRingProps: FocusRingHandlers } {
  const [focused, setFocused] = useState(false);
  return {
    focused,
    focusRingProps: {
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
    },
  };
}
