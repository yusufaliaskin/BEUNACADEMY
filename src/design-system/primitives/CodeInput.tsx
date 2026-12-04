import React, { useRef } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Text } from './Text';

export interface CodeInputProps {
  readonly length?: number;
  /** Boxes per row; wrap to a second row so narrow screens keep 44px targets. */
  readonly columns?: number;
  readonly value: string;
  readonly onChangeText: (next: string) => void;
  readonly label?: string;
  readonly helperText?: string;
  readonly error?: string | null;
  readonly disabled?: boolean;
  readonly autoFocus?: boolean;
  readonly testID?: string;
}

/**
 * Segmented one-time code entry. Accepts pasted multi-character values, keeps one
 * character per box, and advances focus. Inputs stay large enough for accessibility.
 */
export function CodeInput({
  length = 6,
  columns,
  value,
  onChangeText,
  label,
  helperText,
  error,
  disabled = false,
  autoFocus = false,
  testID,
}: CodeInputProps) {
  const { colors, fontScale } = useTheme();
  const refs = useRef<(React.ComponentRef<typeof TextInput> | null)[]>([]);
  const minTarget = getMinTouchTarget();
  const characters = value.toUpperCase().split('').slice(0, length);
  const perRow = Math.max(1, Math.min(columns ?? length, length));
  const rows = Math.ceil(length / perRow);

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
    <View style={styles.container} testID={testID}>
      {label ? (
        <Text variant="label" tone={error ? 'danger' : 'secondary'}>
          {label}
        </Text>
      ) : null}
      <View style={styles.rows} accessibilityLabel={label ?? 'Doğrulama kodu'}>
        {Array.from({ length: rows }).map((_, rowIndex) => (
          <View key={`row-${rowIndex}`} style={styles.row}>
            {Array.from({ length: perRow }).map((__, columnIndex) => {
              const index = rowIndex * perRow + columnIndex;
              if (index >= length) return <View key={`spacer-${index}`} style={styles.box} />;
              const filled = characters[index] ?? '';
              return (
                <TextInput
                  key={index}
                  ref={(node) => { refs.current[index] = node; }}
                  value={filled}
                  onChangeText={(text) => commit(index, text)}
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
                  keyboardType="default"
                  textContentType={index === 0 ? 'oneTimeCode' : 'none'}
                  accessibilityLabel={`Kod hanesi ${index + 1}`}
                  accessibilityValue={{ text: filled || 'boş' }}
                  style={[
                    styles.box,
                    {
                      fontSize: 20 * fontScale,
                      minHeight: Math.max(minTarget, 48),
                      borderRadius: RADIUS.md,
                      borderColor: error ? colors.danger : filled ? colors.accent.primary : colors.border.subtle,
                      backgroundColor: disabled ? colors.disabled.background : colors.surfaceMuted,
                      color: colors.text.primary,
                    },
                  ]}
                />
              );
            })}
          </View>
        ))}
      </View>
      {error ? <Text variant="caption" tone="danger">{error}</Text> : helperText ? (
        <Text variant="caption" tone="secondary">{helperText}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.xs },
  rows: { gap: SPACING.xs },
  row: { flexDirection: 'row', gap: SPACING.xs },
  box: {
    flex: 1,
    borderWidth: 1,
    textAlign: 'center',
    fontSize: 20,
  },
});
