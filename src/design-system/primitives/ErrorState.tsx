import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useTheme } from '@/providers/ThemeProvider';
import { useMotionConfig } from '@/design-system/motion';
import { TR_STRINGS } from '@/localization';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Button } from './Button';
import { Icon } from './Icon';
import { Text } from './Text';

export interface ErrorStateProps {
  title?: string;
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
  testID?: string;
}

export function ErrorState({
  title = TR_STRINGS.common.errorTitle,
  message,
  retryLabel = TR_STRINGS.common.retry,
  onRetry,
  testID,
}: ErrorStateProps) {
  const { colors } = useTheme();
  const { reduceMotion } = useMotionConfig();

  return (
    <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(180)}>
      <View
        testID={testID}
        accessibilityRole="alert"
        style={[
          styles.container,
          {
            backgroundColor: colors.surface,
            borderColor: colors.danger,
            borderRadius: RADIUS.card,
          },
        ]}
      >
        <View style={[styles.iconWrap, { backgroundColor: colors.dangerSubtle }]}>
          <Icon name="alert-circle-outline" size={28} tone="danger" />
        </View>
        <Text variant="cardTitle" align="center">
          {title}
        </Text>
        <Text variant="body" tone="secondary" align="center">
          {message}
        </Text>
        {onRetry ? <Button label={retryLabel} onPress={onRetry} size="md" /> : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xxl,
    gap: SPACING.md,
    borderWidth: 1,
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
