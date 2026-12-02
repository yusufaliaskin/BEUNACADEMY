import React from 'react';
import { TR_STRINGS } from '@/localization';
import { IconButton } from './IconButton';

export interface BackButtonProps {
  onPress?: () => void;
  accessibilityLabel?: string;
  testID?: string;
}

export function BackButton({
  onPress,
  accessibilityLabel = TR_STRINGS.common.back,
  testID,
}: BackButtonProps) {
  return (
    <IconButton
      name="chevron-back"
      size={24}
      variant="surface"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      testID={testID}
    />
  );
}
