import React, { useRef, useState } from 'react';
import {
  Platform,
  StyleSheet,
  TextInput,
  View,
  type LayoutChangeEvent,
  type TextStyle,
} from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import {
  BORDER_WIDTH,
  MAX_FONT_SIZE_MULTIPLIER,
  RADIUS,
  SPACING,
  getMinTouchTarget,
} from '@/design-system/tokens';
import { Text } from './Text';

export interface CodeInputProps {
  readonly length?: number;
  /** Boxes per row; when omitted, automatically wraps (e.g. 4+4 for 8-digit OTP) on narrow screens so cells never overflow at 320dp. */
  readonly columns?: number;
  readonly value: string;
  readonly onChangeText: (next: string) => void;
  readonly label?: string;
  readonly helperText?: string;
  readonly error?: string | null;
  readonly reserveMessageSpace?: boolean;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
  readonly testID?: string;
}

/**
 * Computes responsive columns per row so 6- or 8-digit OTP codes never overflow
 * or compress below readable width at 320dp or 200% font scale.
 */
export function resolveCodeInputColumns(
  length: number,
  availableWidth: number,
  fontScale: number,
  explicitColumns?: number,
): { readonly perRow: number; readonly gap: number } {
  const safeLength = Math.max(1, length);
  if (typeof explicitColumns === 'number' && explicitColumns > 0) {
    return {
      perRow: Math.max(1, Math.min(explicitColumns, safeLength)),
      gap: availableWidth < 340 ? SPACING.xs : SPACING.sm,
    };
  }

  const effectiveScale = Math.min(Math.max(fontScale, 1), 1.5);
  const minCellWidth = Math.round(38 * effectiveScale);
  const gap = availableWidth < 340 ? SPACING.xs : SPACING.sm;
  const singleRowWidth = safeLength * minCellWidth + (safeLength - 1) * gap;

  if (safeLength > 4 && singleRowWidth > availableWidth) {
    return {
      perRow: Math.ceil(safeLength / 2),
      gap: availableWidth < 300 ? SPACING.xs : SPACING.sm,
    };
  }

  return { perRow: safeLength, gap };
}

/**
 * Segmented one-time code entry. Accepts pasted multi-character values, keeps one
 * character per box, advances focus, and wraps responsively (e.g. 4+4 for 8-digit OTP)
 * so narrow 320dp viewports and 200% font scaling never overflow.
 */
export function CodeInput({
  length = 6,
  columns,
  value,
  onChangeText,
  label,
  helperText,
  error,
  reserveMessageSpace = false,
  disabled = false,
  autoFocus = false,
  testID,
}: CodeInputProps) {
  const { colors, fontScale: themeFontScale } = useTheme();
  const { width: viewportWidth, gutter, fontScale: windowFontScale } = useWindowSizeClass();
  const refs = useRef<(React.ComponentRef<typeof TextInput> | null)[]>([]);
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);

  const effectiveFontScale = Math.max(themeFontScale, windowFontScale);
  const availableWidth = measuredWidth ?? Math.max(240, viewportWidth - gutter * 2);
  const { perRow, gap } = resolveCodeInputColumns(
    length,
    availableWidth,
    effectiveFontScale,
    columns,
  );
  const rows = Math.ceil(length / perRow);
  const minTarget = getMinTouchTarget();
  const characters = value.toUpperCase().split('').slice(0, length);
  const hasError = Boolean(error);
  const showMessageSlot = hasError || Boolean(helperText) || reserveMessageSpace;
  const cellFontSize = Math.min(
    22,
    Math.max(16, Math.round(20 * Math.min(effectiveFontScale, 1.35))),
  );
  const cellHeight = Math.max(minTarget, 48);

  const handleContainerLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.floor(event.nativeEvent.layout.width);
    if (nextWidth > 0 && (measuredWidth === null || Math.abs(nextWidth - measuredWidth) > 1)) {
      setMeasuredWidth(nextWidth);
    }
  };

  const commit = (index: number, raw: string) => {
    const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!clean) {
      const next = value.slice(0, index) + value.slice(index + 1);
      onChangeText(next.slice(0, length));
      return;
    }
    const before = value.slice(0, index);
    const after = value.slice(index + clean.length);
    const next = (before + clean + after).slice(0, length);
    onChangeText(next);
    const focusIndex = Math.min(index + clean.length, length - 1);
    refs.current[focusIndex]?.focus();
  };

  return (
    <View style={styles.container} testID={testID} onLayout={handleContainerLayout}>
      {label ? (
        <Text variant="label" tone={hasError ? 'danger' : 'secondary'}>
          {label}
        </Text>
      ) : null}
      <View
        style={[styles.rows, { gap }]}
        accessibilityLabel={label ?? 'Doğrulama kodu'}
      >
        {Array.from({ length: rows }).map((_, rowIndex) => (
          <View
            key={`row-${rowIndex}`}
            testID={testID ? `${testID}-row-${rowIndex}` : undefined}
            style={[styles.row, { gap }]}
          >
            {Array.from({ length: perRow }).map((__, columnIndex) => {
              const index = rowIndex * perRow + columnIndex;
              if (index >= length) {
                return <View key={`spacer-${index}`} style={styles.spacer} />;
              }
              const filled = characters[index] ?? '';
              const isFocused = focusedIndex === index;
              const borderColor = hasError
                ? colors.danger
                : isFocused
                  ? colors.focus
                  : filled
                    ? colors.accent.primary
                    : colors.border.subtle;
              const borderWidth = isFocused || hasError ? BORDER_WIDTH.focus : BORDER_WIDTH.thin;

              return (
                <TextInput
                  key={index}
                  testID={testID ? `${testID}-cell-${index}` : undefined}
                  ref={(node) => {
                    refs.current[index] = node;
                  }}
                  value={filled}
                  onChangeText={(text) => commit(index, text)}
                  onFocus={() => setFocusedIndex(index)}
                  onBlur={() => setFocusedIndex((current) => (current === index ? null : current))}
                  onKeyPress={({ nativeEvent }) => {
                    if (nativeEvent.key === 'Backspace' && !filled && index > 0) {
                      refs.current[index - 1]?.focus();
                    }
                  }}
                  editable={!disabled}
                  autoFocus={autoFocus && index === 0}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={length}
                  maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                  keyboardType="default"
                  textContentType={index === 0 ? 'oneTimeCode' : 'none'}
                  accessibilityLabel={`Kod hanesi ${index + 1}`}
                  accessibilityValue={{ text: filled || 'boş' }}
                  style={[
                    styles.box,
                    {
                      fontSize: cellFontSize,
                      minHeight: cellHeight,
                      borderRadius: RADIUS.md,
                      borderColor,
                      borderWidth,
                      backgroundColor: disabled
                        ? colors.disabled.background
                        : isFocused
                          ? colors.surface
                          : colors.surfaceMuted,
                      color: disabled ? colors.disabled.text : colors.text.primary,
                    },
                    Platform.OS === 'web'
                      ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as TextStyle)
                      : null,
                  ]}
                />
              );
            })}
          </View>
        ))}
      </View>
      {showMessageSlot ? (
        <View style={styles.messageSlot}>
          {hasError ? (
            <Text variant="caption" tone="danger" accessibilityRole="alert">
              {error}
            </Text>
          ) : helperText ? (
            <Text variant="caption" tone="secondary">
              {helperText}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.xs,
    width: '100%',
  },
  rows: {
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    width: '100%',
    justifyContent: 'center',
  },
  box: {
    flex: 1,
    minWidth: 34,
    maxWidth: 56,
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
    paddingHorizontal: 0,
    paddingVertical: 0,
    fontWeight: '600',
  },
  spacer: {
    flex: 1,
    minWidth: 34,
    maxWidth: 56,
  },
  messageSlot: {
    minHeight: 18,
    justifyContent: 'center',
  },
});
