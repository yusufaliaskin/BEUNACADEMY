import React, { useState } from 'react';
import { TR_STRINGS } from '@/localization';
import { IconButton } from './IconButton';
import { TextField, type TextFieldProps } from './TextField';

export interface PasswordFieldProps extends Omit<TextFieldProps, 'secureTextEntry' | 'trailing'> {
  initialRevealed?: boolean;
}

export function PasswordField({
  initialRevealed = false,
  autoCapitalize = 'none',
  autoCorrect = false,
  ...rest
}: PasswordFieldProps) {
  const [revealed, setRevealed] = useState(initialRevealed);

  return (
    <TextField
      secureTextEntry={!revealed}
      autoCapitalize={autoCapitalize}
      autoCorrect={autoCorrect}
      trailing={
        <IconButton
          name={revealed ? 'eye-off-outline' : 'eye-outline'}
          size={20}
          selected={revealed}
          accessibilityLabel={
            revealed ? TR_STRINGS.common.hidePassword : TR_STRINGS.common.showPassword
          }
          onPress={() => setRevealed((prev) => !prev)}
        />
      }
      {...rest}
    />
  );
}
