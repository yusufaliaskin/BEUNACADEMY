import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import type { LessonType } from '@/contracts';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { Badge } from '@/design-system/primitives/Badge';
import { Icon, type IconName } from '@/design-system/primitives/Icon';
import { Text } from '@/design-system/primitives/Text';

export type LessonRowStatus = 'default' | 'active' | 'completed' | 'locked';

export interface LessonRowProps {
  index: number;
  title: string;
  type?: LessonType;
  durationMinutes?: number | null;
  status?: LessonRowStatus;
  onPress?: () => void;
  testID?: string;
}

const ICON_BY_TYPE: Record<LessonType, IconName> = {
  reading: 'document-text-outline',
  video: 'play-circle-outline',
  quiz: 'help-circle-outline',
  practice: 'code-slash-outline',
};

export function LessonRow({
  index,
  title,
  type = 'reading',
  durationMinutes,
  status = 'default',
  onPress,
  testID,
}: LessonRowProps) {
  const { colors } = useTheme();
  const isLocked = status === 'locked';
  const isCompleted = status === 'completed';
  const isActive = status === 'active';

  const statusBadge = isCompleted
    ? { label: TR_STRINGS.learning.completed, tone: 'success' as const, icon: 'checkmark-circle' as IconName }
    : isLocked
      ? { label: TR_STRINGS.learning.locked, tone: 'neutral' as const, icon: 'lock-closed-outline' as IconName }
      : isActive
        ? { label: TR_STRINGS.learning.inProgress, tone: 'accent' as const, icon: 'play' as IconName }
        : null;

  return (
    <Pressable
      testID={testID}
      disabled={isLocked || !onPress}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={Platform.OS === 'web' ? undefined : `${index}. ${title}`}
      accessibilityState={{ disabled: isLocked, selected: isActive }}
      style={({ pressed }) => [
        styles.row,
        {
          minHeight: Math.max(64, getMinTouchTarget()),
          backgroundColor: isActive ? colors.accent.subtle : colors.surface,
          borderColor: isActive ? colors.accent.primary : colors.border.subtle,
          borderRadius: RADIUS.md,
          opacity: pressed && !isLocked ? 0.86 : 1,
        },
      ]}
    >
      <View
        style={[
          styles.iconCircle,
          {
            backgroundColor: isCompleted
              ? colors.successSubtle
              : isLocked
                ? colors.surfaceMuted
                : colors.accent.subtle,
          },
        ]}
      >
        <Icon
          name={isCompleted ? 'checkmark' : isLocked ? 'lock-closed-outline' : ICON_BY_TYPE[type]}
          size={18}
          tone={isCompleted ? 'success' : isLocked ? 'muted' : 'accent'}
        />
      </View>

      <View style={styles.body}>
        <Text
          variant="label"
          tone={isLocked ? 'muted' : 'primary'}
          numberOfLines={2}
          ellipsizeMode="tail"
        >
          {index}. {title}
        </Text>
        {typeof durationMinutes === 'number' && durationMinutes > 0 ? (
          <Text variant="metadata" tone="secondary" tabular>
            {TR_STRINGS.learning.durationMinutes(durationMinutes)}
          </Text>
        ) : null}
      </View>

      {statusBadge ? (
        <Badge label={statusBadge.label} tone={statusBadge.tone} icon={statusBadge.icon} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderWidth: 1,
    gap: SPACING.md,
    marginLeft: SPACING.md,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
});
