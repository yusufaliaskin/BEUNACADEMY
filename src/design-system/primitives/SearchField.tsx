import React from 'react';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { FIGMA_REFERENCE, RADIUS } from '@/design-system/tokens';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { TextField, type TextFieldProps } from './TextField';

export interface SearchFieldProps
  extends Omit<TextFieldProps, 'leading' | 'trailing' | 'inputWrapperStyle'> {
  onClear?: () => void;
  trailingAction?: React.ReactNode;
}

/**
 * 52dp height search bar aligned with Figma reference node 5157:165 (335x52).
 * Leading magnifying glass and trailing clear/action icons are optically centered.
 */
export function SearchField({
  value,
  placeholder = TR_STRINGS.common.search,
  accessibilityLabel,
  editable = true,
  onClear,
  trailingAction,
  returnKeyType = 'search',
  ...rest
}: SearchFieldProps) {
  const { colors } = useTheme();
  const hasValue = Boolean(value && value.length > 0);

  return (
    <TextField
      value={value}
      editable={editable}
      placeholder={placeholder}
      accessibilityLabel={accessibilityLabel ?? placeholder}
      returnKeyType={returnKeyType}
      inputWrapperStyle={{
        minHeight: FIGMA_REFERENCE.controlBar.height,
        borderRadius: RADIUS.input,
        backgroundColor: colors.surfaceMuted,
      }}
      leading={<Icon name="search-outline" size={20} tone="muted" />}
      trailing={
        hasValue && onClear ? (
          <IconButton
            name="close-circle"
            size={20}
            accessibilityLabel={TR_STRINGS.common.clear}
            onPress={onClear}
          />
        ) : (
          trailingAction
        )
      }
      {...rest}
    />
  );
}
