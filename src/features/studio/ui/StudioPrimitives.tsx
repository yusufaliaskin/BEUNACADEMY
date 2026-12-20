import React from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { CourseSummary } from '@/contracts/models';
import { useTheme } from '@/providers/ThemeProvider';
import {
  BORDER_WIDTH,
  RADIUS,
  SPACING,
  getMinTouchTarget,
} from '@/design-system/tokens';
import { Badge, Icon, Text, type IconName } from '@/design-system/primitives';

type CourseReviewStatus = NonNullable<CourseSummary['reviewStatus']>;

export const COURSE_REVIEW_LABELS: Readonly<Record<CourseReviewStatus, string>> = {
  draft: 'Taslak',
  submitted: 'İnceleme bekliyor',
  changes_requested: 'Düzeltme istendi',
  approved: 'Onaylandı',
  published: 'Yayında',
  archived: 'Arşivlendi',
};

export function getCourseReviewStatus(course: CourseSummary): CourseReviewStatus {
  return course.reviewStatus ?? (course.published ? 'published' : 'draft');
}

export function StudioCourseStatus({ course }: { readonly course: CourseSummary }) {
  const status = getCourseReviewStatus(course);
  const tone = status === 'published' || status === 'approved'
    ? 'success'
    : status === 'changes_requested' ? 'warning' : 'neutral';
  return <Badge label={COURSE_REVIEW_LABELS[status]} tone={tone} />;
}

/**
 * Shared multiline wrapper styles for `TextField` in Admin Studio forms.
 * Aligns text to the top and provides ample vertical height & padding so
 * multiline textareas never clip their bottom visible line on Web/iOS/Android.
 */
export const STUDIO_MULTILINE_WRAPPER = StyleSheet.create({
  sm: {
    minHeight: 104,
    alignItems: 'flex-start',
    paddingVertical: SPACING.xs,
  },
  md: {
    minHeight: 136,
    alignItems: 'flex-start',
    paddingVertical: SPACING.xs,
  },
  lg: {
    minHeight: 208,
    alignItems: 'flex-start',
    paddingVertical: SPACING.sm,
  },
});

export interface StudioSectionHeaderProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly trailing?: React.ReactNode;
  readonly style?: StyleProp<ViewStyle>;
}

/** Single authoritative section header — prevents duplicated outer/inner titles. */
export function StudioSectionHeader({
  title,
  subtitle,
  trailing,
  style,
}: StudioSectionHeaderProps) {
  return (
    <View style={[styles.sectionHeader, style]}>
      <View style={styles.sectionHeaderText}>
        <Text variant="cardTitle">{title}</Text>
        {subtitle ? (
          <Text variant="caption" tone="secondary">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? <View style={styles.sectionHeaderTrailing}>{trailing}</View> : null}
    </View>
  );
}

export interface StudioHorizontalTabOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: IconName;
  readonly count?: number;
  readonly testID?: string;
}

export interface StudioHorizontalTabsProps<T extends string> {
  readonly options: readonly StudioHorizontalTabOption<T>[];
  readonly value: T;
  readonly onChange: (next: T) => void;
  readonly testID?: string;
  readonly accessibilityLabel?: string;
}

/**
 * Tabs wrap at available width so every section remains visible and keyboard reachable.
 */
export function StudioHorizontalTabs<T extends string>({
  options,
  value,
  onChange,
  testID,
  accessibilityLabel,
}: StudioHorizontalTabsProps<T>) {
  const { colors } = useTheme();
  const [focused, setFocused] = React.useState<T | null>(null);
  const minTarget = Math.max(getMinTouchTarget(), 48);

  return (
    <View
      style={styles.tabScrollContent}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const labelText =
          typeof option.count === 'number'
            ? `${option.label} (${option.count})`
            : option.label;
        return (
          <Pressable
            key={option.value}
            testID={option.testID}
            onPress={() => onChange(option.value)}
            onFocus={() => setFocused(option.value)}
            onBlur={() => setFocused(null)}
            accessibilityRole="tab"
            accessibilityLabel={labelText}
            accessibilityState={{ selected }}
            {...(Platform.OS === 'web' ? { 'aria-selected': selected } : {})}
            style={({ pressed }) => [
              styles.tabPill,
              {
                minHeight: minTarget,
                borderRadius: RADIUS.pill,
                backgroundColor: selected
                  ? colors.primaryAction.background
                  : colors.surface,
                borderColor: focused === option.value ? colors.focus : selected
                  ? colors.primaryAction.background
                  : colors.border.subtle,
                borderWidth: focused === option.value ? BORDER_WIDTH.focus : BORDER_WIDTH.thin,
                opacity: pressed ? 0.84 : 1,
              },
            ]}
          >
            {option.icon ? (
              <Icon
                name={option.icon}
                size={16}
                color={
                  selected
                    ? colors.primaryAction.foreground
                    : colors.text.secondary
                }
              />
            ) : null}
            <Text
              variant="label"
              style={{
                color: selected
                  ? colors.primaryAction.foreground
                  : colors.text.primary,
              }}
            >
              {labelText}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export type StudioKpiTone = 'brand' | 'success' | 'warning' | 'info' | 'neutral';

export interface StudioKpiTileProps {
  readonly label: string;
  readonly value: string;
  readonly icon?: IconName;
  readonly tone?: StudioKpiTone;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

/** Framed KPI sub-tile with hairline border, icon, tabular value, and safe wrapping. */
export function StudioKpiTile({
  label,
  value,
  icon,
  tone = 'neutral',
  style,
  testID,
}: StudioKpiTileProps) {
  const { colors } = useTheme();
  const iconColor =
    tone === 'brand'
      ? colors.brand.primary
      : tone === 'success'
        ? colors.success
        : tone === 'warning'
          ? colors.warning
          : tone === 'info'
            ? colors.info
            : colors.text.secondary;

  return (
    <View
      testID={testID}
      style={[
        styles.kpiTile,
        {
          backgroundColor: colors.surfaceMuted,
          borderColor: colors.border.subtle,
          borderRadius: RADIUS.row,
        },
        style,
      ]}
    >
      <View style={styles.kpiHeader}>
        {icon ? <Icon name={icon} size={15} color={iconColor} /> : null}
        <Text variant="caption" tone="secondary" style={styles.kpiLabel}>
          {label}
        </Text>
      </View>
      <Text variant="sectionTitle" tabular style={styles.kpiValue}>
        {value}
      </Text>
    </View>
  );
}

export function StudioSubCard({
  children,
  style,
  testID,
}: {
  readonly children: React.ReactNode;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      style={[
        styles.subCard,
        {
          backgroundColor: colors.surfaceMuted,
          borderColor: colors.border.subtle,
          borderRadius: RADIUS.row,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export interface StudioStatusBannerProps {
  readonly message: string;
  readonly tone?: 'info' | 'success' | 'danger';
  readonly testID?: string;
}

/** Tokenized inline feedback banner for Studio forms & mutations. */
export function StudioStatusBanner({
  message,
  tone = 'info',
  testID,
}: StudioStatusBannerProps) {
  const { colors } = useTheme();
  const bgColor =
    tone === 'success'
      ? colors.successSubtle
      : tone === 'danger'
        ? colors.dangerSubtle
        : colors.infoSubtle;
  const borderColor =
    tone === 'success'
      ? colors.success
      : tone === 'danger'
        ? colors.danger
        : colors.info;
  const iconName: IconName =
    tone === 'success'
      ? 'checkmark-circle-outline'
      : tone === 'danger'
        ? 'alert-circle-outline'
        : 'information-circle-outline';
  const textTone = tone === 'success' ? 'success' : tone === 'danger' ? 'danger' : 'info';

  return (
    <View
      testID={testID}
      accessibilityLiveRegion="polite"
      accessibilityRole={tone === 'danger' ? 'alert' : 'text'}
      style={[
        styles.statusBanner,
        {
          backgroundColor: bgColor,
          borderColor,
          borderRadius: RADIUS.md,
        },
      ]}
    >
      <Icon name={iconName} size={18} color={borderColor} />
      <Text variant="bodySmall" tone={textTone} style={styles.statusBannerText}>
        {message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  sectionHeaderText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sectionHeaderTrailing: {
    flexShrink: 0,
  },
  tabScrollContent: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    paddingVertical: 2,
    paddingRight: SPACING.sm,
  },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderWidth: BORDER_WIDTH.thin,
  },
  kpiTile: {
    padding: SPACING.md,
    borderWidth: BORDER_WIDTH.hairline,
    gap: SPACING.xs,
    minWidth: 0,
  },
  kpiHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minWidth: 0,
  },
  kpiLabel: {
    flex: 1,
    minWidth: 0,
  },
  kpiValue: {
    minWidth: 0,
  },
  subCard: {
    padding: SPACING.md,
    borderWidth: BORDER_WIDTH.hairline,
    gap: SPACING.sm,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderWidth: BORDER_WIDTH.hairline,
  },
  statusBannerText: {
    flex: 1,
    minWidth: 0,
  },
});
