import React from 'react';
import { TR_STRINGS } from '@/localization';
import { IconButton, type IconButtonProps } from './IconButton';

export interface BackButtonProps {
  onPress?: () => void;
  accessibilityLabel?: string;
  variant?: IconButtonProps['variant'];
  testID?: string;
}

export function BackButton({
  onPress,
  accessibilityLabel = TR_STRINGS.common.back,
  variant = 'surface',
  testID,
}: BackButtonProps) {
  return (
    <IconButton
      name="chevron-back"
      size={22}
      variant={variant}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      testID={testID}
    />
  );
}
