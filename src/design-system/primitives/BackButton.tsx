import React from 'react';
import { TR_STRINGS } from '@/localization';
import { useSafeBack } from '@/design-system/navigation/useSafeBack';
import { IconButton, type IconButtonProps } from './IconButton';

export interface BackButtonProps {
  /**
   * Omit for the default behaviour: a history-aware back that falls back to the app
   * root on a cold entry (deep link, push, fresh browser URL). Supply it only when the
   * screen must run extra work first, such as an unsaved-changes confirmation.
   */
  onPress?: () => void;
  accessibilityLabel?: string;
  variant?: IconButtonProps['variant'];
  testID?: string;
}

/** Mounted only when no caller-supplied handler exists, so the router hook stays lazy. */
function DefaultBackButton(props: Omit<BackButtonProps, 'onPress'>) {
  const goBack = useSafeBack();
  return <BackButtonInner {...props} onPress={goBack} />;
}

function BackButtonInner({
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

export function BackButton(props: BackButtonProps) {
  return props.onPress ? <BackButtonInner {...props} /> : <DefaultBackButton {...props} />;
}
