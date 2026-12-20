import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: IconName;
  actionLabel?: string;
  onAction?: () => void;
  testID?: string;
}

export function EmptyState({
  title,
  description,
  icon = 'book-outline',
  actionLabel,
  onAction,
  testID,
}: EmptyStateProps) {
  const { colors } = useTheme();

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border.subtle,
          borderRadius: RADIUS.card,
        },
      ]}
    >
      <View style={[styles.iconWrap, { backgroundColor: colors.accent.subtle }]}>
        <Icon name={icon} size={24} tone="accent" />
      </View>
      <Text variant="cardTitle" align="center" style={styles.copy}>
        {title}
      </Text>
      {description ? (
        <Text variant="body" tone="secondary" align="center" style={styles.copy}>
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} size="md" />
      ) : null}
    </View>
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
