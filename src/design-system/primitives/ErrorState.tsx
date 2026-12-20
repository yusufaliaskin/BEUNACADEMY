import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { useMotionConfig } from '@/design-system/motion';
import { TR_STRINGS } from '@/localization';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { Button } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';

export interface ErrorStateProps {
  title?: string;
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
  /**
   * Optional forward action for error states where retrying cannot help — an unbound
   * session or an unavailable capability. Without it those states are a dead end.
   */
  actionLabel?: string;
  onAction?: () => void;
  testID?: string;
}

export function ErrorState({
  title = TR_STRINGS.common.errorTitle,
  message,
  retryLabel = TR_STRINGS.common.retry,
  onRetry,
  actionLabel,
  onAction,
  testID,
}: ErrorStateProps) {
  const { colors } = useTheme();
  const { reduceMotion, durationFor } = useMotionConfig();

  return (
    <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(durationFor('contentReveal'))}>
      <View
        testID={testID}
        accessibilityRole="alert"
        style={[
          styles.container,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border.subtle,
            borderRadius: RADIUS.card,
          },
        ]}
      >
        <View style={[styles.iconWrap, { backgroundColor: colors.dangerSubtle }]}>
          <Icon name="alert-circle-outline" size={24} tone="danger" />
        </View>
        <Text variant="cardTitle" align="center" style={styles.copy}>
          {title}
        </Text>
        <Text variant="body" tone="secondary" align="center" style={styles.copy}>
          {message}
        </Text>
        {onRetry ? <Button label={retryLabel} onPress={onRetry} size="md" /> : null}
        {onAction && actionLabel ? (
          <Button
            label={actionLabel}
            variant={onRetry ? 'secondary' : 'primary'}
            size="md"
            onPress={onAction}
            testID={testID ? `${testID}-action` : 'error-state-action'}
          />
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
    gap: SPACING.md,
    borderWidth: BORDER_WIDTH.thin,
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    maxWidth: 420,
  },
});
