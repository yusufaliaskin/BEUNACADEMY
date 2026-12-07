import React from 'react';
import { StyleSheet, View, type DimensionValue } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { BORDER_WIDTH, FIGMA_REFERENCE, LAYOUT_SPACING, RADIUS, SPACING } from '@/design-system/tokens';
import { Skeleton } from '@/design-system/primitives/Skeleton';

export interface ScreenSkeletonProps {
  active?: boolean;
}

function CardSkeleton({ children, style }: { children: React.ReactNode; style?: object }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border.subtle }, style]}>
      {children}
    </View>
  );
}

function Lines({ widths, gap = SPACING.sm, active }: { widths: DimensionValue[]; gap?: number; active?: boolean }) {
  return (
    <View style={{ gap }}>
      {widths.map((width, index) => (
        <Skeleton key={index} height={12} width={width} radius={RADIUS.sm} active={active} />
      ))}
    </View>
  );
}

/** Mirrors Home: continue rail with 16:9 covers, categories and featured courses. */
export function HomeSkeleton({ active = true }: ScreenSkeletonProps) {
  return (
    <View style={styles.stack} testID="home-loading-skeleton">
      <View style={styles.sectionHeader}>
        <Skeleton height={22} width={180} radius={RADIUS.sm} active={active} />
        <Skeleton height={16} width={34} radius={RADIUS.sm} active={active} />
      </View>
      <View style={styles.continueRail}>
        {[0, 1].map((index) => (
          <CardSkeleton key={index} style={styles.continueCard}>
            <View style={styles.continueRow}>
              <Skeleton height={72} width={72} radius={RADIUS.md} active={active} />
              <View style={styles.featureBody}>
                <Skeleton height={14} width="90%" radius={RADIUS.xs} active={active} />
                <Skeleton height={11} width="64%" radius={RADIUS.xs} active={active} />
                <Skeleton height={4} radius={RADIUS.sm} active={active} />
                <Skeleton height={24} width={72} radius={RADIUS.sm} active={active} />
              </View>
            </View>
          </CardSkeleton>
        ))}
      </View>
      <View style={styles.sectionHeader}>
        <Skeleton height={22} width={120} radius={RADIUS.sm} active={active} />
        <Skeleton height={16} width={34} radius={RADIUS.sm} active={active} />
      </View>
      <View style={styles.categoryRow}>
        {[0, 1, 2].map((index) => (
          <CardSkeleton key={index} style={styles.categoryCard}>
            <Skeleton height={34} width={34} radius={RADIUS.md} active={active} />
            <Skeleton height={12} width={index === 1 ? '86%' : '62%'} radius={RADIUS.xs} active={active} />
          </CardSkeleton>
        ))}
      </View>
      <View style={styles.sectionHeader}>
        <Skeleton height={22} width={150} radius={RADIUS.sm} active={active} />
        <Skeleton height={16} width={34} radius={RADIUS.sm} active={active} />
      </View>
      {[0, 1].map((index) => (
        <CardSkeleton key={index} style={styles.featureRow}>
          <Skeleton height={78} width={124} radius={RADIUS.md} active={active} />
          <View style={styles.featureBody}>
            <Skeleton height={11} width="42%" radius={RADIUS.xs} active={active} />
            <Lines widths={['88%', '60%']} gap={SPACING.xs} active={active} />
            <Skeleton height={5} radius={RADIUS.pill} active={active} />
          </View>
        </CardSkeleton>
      ))}
    </View>
  );
}

/** Mirrors authenticated course detail: cover, title, metadata, progress and CTA. */
export function CourseDetailSkeleton({ active = true }: ScreenSkeletonProps) {
  return (
    <View style={styles.stack} testID="course-loading-skeleton">
      <Skeleton height={190} radius={RADIUS.card} active={active} />
      <Skeleton height={14} width="34%" radius={RADIUS.xs} active={active} />
      <Lines widths={['88%', '64%']} gap={SPACING.sm} active={active} />
      <View style={styles.chipRow}>
        {[64, 82, 92].map((width) => (
          <Skeleton key={width} height={28} width={width} radius={RADIUS.pill} active={active} />
        ))}
      </View>
      <CardSkeleton style={styles.detailCard}>
        <View style={styles.instructorRow}>
          <Skeleton height={40} width={40} radius={RADIUS.pill} active={active} />
          <Lines widths={[120, 86]} gap={SPACING.xs} active={active} />
        </View>
        <Skeleton height={6} radius={RADIUS.pill} active={active} />
        <Skeleton height={48} radius={RADIUS.control} active={active} />
      </CardSkeleton>
      <View style={styles.tabsRow}>
        <Skeleton height={34} width="48%" radius={RADIUS.control} active={active} />
        <Skeleton height={34} width="48%" radius={RADIUS.control} active={active} />
      </View>
      <Lines widths={['100%', '96%', '72%']} active={active} />
    </View>
  );
}

/** Mirrors lesson reader: badge, title, objective card, action toolbar, body copy. */
export function LessonReaderSkeleton({ active = true }: ScreenSkeletonProps) {
  return (
    <View style={styles.stack} testID="lesson-loading-skeleton">
      <View style={styles.chipRow}>
        <Skeleton height={28} width={86} radius={RADIUS.pill} active={active} />
        <Skeleton height={28} width={112} radius={RADIUS.pill} active={active} />
      </View>
      <Skeleton height={12} width="38%" radius={RADIUS.xs} active={active} />
      <Skeleton height={30} width="82%" radius={RADIUS.sm} active={active} />
      <CardSkeleton style={styles.objectiveCard}>
        <Skeleton height={13} width={82} radius={RADIUS.xs} active={active} />
        <Lines widths={['96%', '84%', '62%']} active={active} />
      </CardSkeleton>
      <View style={styles.toolbar}>
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} height={48} style={styles.toolbarItem} radius={RADIUS.control} active={active} />
        ))}
      </View>
      <Lines widths={['100%', '94%', '100%', '76%']} active={active} />
      <Skeleton height={18} width="44%" radius={RADIUS.sm} active={active} />
      <Lines widths={['98%', '90%', '100%', '64%']} active={active} />
    </View>
  );
}

/** Mirrors Explore: learning-path banner, category chips and list course cards. */
export function ExploreSkeleton({ active = true }: ScreenSkeletonProps) {
  return (
    <View style={styles.stack} testID="explore-loading-skeleton">
      <CardSkeleton style={styles.banner}>
        <View style={styles.featureBody}>
          <Skeleton height={18} width="52%" radius={RADIUS.sm} active={active} />
          <Skeleton height={12} width="82%" radius={RADIUS.xs} active={active} />
        </View>
        <Skeleton height={38} width={104} radius={RADIUS.control} active={active} />
      </CardSkeleton>
      <View style={styles.chipRow}>
        {[52, 112, 128, 96].map((width) => (
          <Skeleton key={width} height={34} width={width} radius={RADIUS.pill} active={active} />
        ))}
      </View>
      {[0, 1, 2, 3].map((index) => (
        <CardSkeleton key={index} style={styles.featureRow}>
          <Skeleton height={78} width={108} radius={RADIUS.md} active={active} />
          <View style={styles.featureBody}>
            <Skeleton height={11} width="38%" radius={RADIUS.xs} active={active} />
            <Lines widths={['90%', '62%']} gap={SPACING.xs} active={active} />
            <Skeleton height={12} width="54%" radius={RADIUS.xs} active={active} />
          </View>
          <Skeleton height={36} width={36} radius={RADIUS.pill} active={active} />
        </CardSkeleton>
      ))}
    </View>
  );
}

/** Mirrors My Learning: segmented tabs and enrolled course cards. */
export function MyLearningSkeleton({ active = true }: ScreenSkeletonProps) {
  return (
    <View style={styles.stack} testID="my-learning-loading-skeleton">
      <Skeleton height={40} radius={RADIUS.control} active={active} />
      {[0, 1].map((index) => (
        <CardSkeleton key={index} style={styles.learningCard}>
          <Skeleton height={132} radius={RADIUS.md} active={active} />
          <Skeleton height={18} width="78%" radius={RADIUS.sm} active={active} />
          <Lines widths={['48%', '66%']} gap={SPACING.xs} active={active} />
          <Skeleton height={6} radius={RADIUS.pill} active={active} />
          <Skeleton height={38} width="46%" radius={RADIUS.control} active={active} />
        </CardSkeleton>
      ))}
    </View>
  );
}

/** Mirrors Profile: balanced identity hero, compact stats and grouped learning tools. */
export function ProfileSkeleton({ active = true }: ScreenSkeletonProps) {
  return (
    <View style={styles.stack} testID="profile-loading-skeleton">
      <CardSkeleton style={styles.profileHero}>
        <Skeleton height={82} width={82} radius={RADIUS.pill} active={active} />
        <View style={styles.featureBody}>
          <Skeleton height={24} width="62%" radius={RADIUS.sm} active={active} />
          <Skeleton height={13} width="38%" radius={RADIUS.xs} active={active} />
          <Skeleton height={22} width={78} radius={RADIUS.pill} active={active} />
        </View>
      </CardSkeleton>
      <CardSkeleton style={styles.statsCard}>
        <View style={styles.statsRow}>
          {[0, 1, 2, 3].map((index) => (
            <View key={index} style={styles.statCell}>
              <Skeleton height={26} width={34} radius={RADIUS.sm} active={active} />
              <Skeleton height={11} width={62} radius={RADIUS.xs} active={active} />
            </View>
          ))}
        </View>
      </CardSkeleton>
      <CardSkeleton style={styles.toolsCard}>
        <Skeleton height={18} width={124} radius={RADIUS.sm} active={active} />
        <View style={styles.toolGrid}>
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Skeleton key={index} height={62} style={styles.toolCell} radius={RADIUS.control} active={active} />
          ))}
        </View>
      </CardSkeleton>
    </View>
  );
}

export function NotificationListSkeleton({ active = true }: ScreenSkeletonProps) {
  return (
    <View style={styles.stack} testID="notifications-loading-skeleton">
      {[0, 1, 2, 3].map((index) => (
        <CardSkeleton key={index} style={styles.notificationRow}>
          <Skeleton height={40} width={40} radius={RADIUS.pill} active={active} />
          <View style={styles.featureBody}>
            <Skeleton height={14} width="58%" radius={RADIUS.xs} active={active} />
            <Lines widths={['92%', '64%']} gap={SPACING.xs} active={active} />
          </View>
        </CardSkeleton>
      ))}
    </View>
  );
}

export function StatisticsSkeleton({ active = true }: ScreenSkeletonProps) {
  return (
    <View style={styles.stack} testID="stats-loading-skeleton">
      <View style={styles.statsRow}>
        {[0, 1].map((index) => (
          <CardSkeleton key={index} style={styles.statTile}>
            <Skeleton height={28} width="52%" radius={RADIUS.sm} active={active} />
            <Skeleton height={12} width="72%" radius={RADIUS.xs} active={active} />
          </CardSkeleton>
        ))}
      </View>
      <CardSkeleton style={styles.chartCard}>
        <Skeleton height={18} width="44%" radius={RADIUS.sm} active={active} />
        <Skeleton height={150} radius={RADIUS.md} active={active} />
      </CardSkeleton>
      {[0, 1, 2, 3].map((index) => (
        <CardSkeleton key={index} style={styles.listRow}>
          <Skeleton height={34} width={34} radius={RADIUS.pill} active={active} />
          <View style={styles.featureBody}>
            <Skeleton height={13} width="52%" radius={RADIUS.xs} active={active} />
            <Skeleton height={11} width="34%" radius={RADIUS.xs} active={active} />
          </View>
        </CardSkeleton>
      ))}
    </View>
  );
}

export function AdminAnalyticsSkeleton({ active = true }: ScreenSkeletonProps) {
  return (
    <View style={styles.stack} testID="admin-analytics-loading-skeleton">
      <View style={styles.statsRow}>
        {[0, 1, 2, 3].map((index) => (
          <CardSkeleton key={index} style={styles.statTile}>
            <Skeleton height={12} width="70%" radius={RADIUS.xs} active={active} />
            <Skeleton height={28} width="44%" radius={RADIUS.sm} active={active} />
          </CardSkeleton>
        ))}
      </View>
      <CardSkeleton style={styles.chartCard}>
        <Skeleton height={18} width="36%" radius={RADIUS.sm} active={active} />
        <Skeleton height={130} radius={RADIUS.md} active={active} />
      </CardSkeleton>
    </View>
  );
}

export function EditorSkeleton({ active = true }: ScreenSkeletonProps) {
  return (
    <View style={styles.stack} testID="editor-loading-skeleton">
      <Skeleton height={18} width="42%" radius={RADIUS.sm} active={active} />
      {[0, 1, 2].map((index) => (
        <CardSkeleton key={index} style={styles.editorBlock}>
          <Skeleton height={12} width="34%" radius={RADIUS.xs} active={active} />
          <Skeleton height={44} radius={RADIUS.control} active={active} />
        </CardSkeleton>
      ))}
      <Skeleton height={46} width="100%" radius={RADIUS.control} active={active} />
    </View>
  );
}

export function GenericListSkeleton({ active = true, rows = 5 }: ScreenSkeletonProps & { rows?: number }) {
  return (
    <View style={styles.stack} testID="list-loading-skeleton">
      {Array.from({ length: rows }).map((_, index) => (
        <CardSkeleton key={index} style={styles.listRow}>
          <Skeleton height={38} width={38} radius={RADIUS.md} active={active} />
          <View style={styles.featureBody}>
            <Skeleton height={14} width="58%" radius={RADIUS.xs} active={active} />
            <Skeleton height={11} width="38%" radius={RADIUS.xs} active={active} />
          </View>
          <Skeleton height={18} width={18} radius={RADIUS.xs} active={active} />
        </CardSkeleton>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: LAYOUT_SPACING.cardGap },
  card: {
    borderRadius: RADIUS.card,
    borderWidth: BORDER_WIDTH.thin,
    padding: LAYOUT_SPACING.cardPadding,
    gap: SPACING.sm,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: SPACING.xs },
  rail: { flexDirection: 'row', gap: SPACING.md, overflow: 'hidden' },
  railCard: { width: FIGMA_REFERENCE.railCourseCard.width, minHeight: 300 },
  continueRail: { flexDirection: 'row', gap: SPACING.md, overflow: 'hidden' },
  continueCard: { width: 268, minHeight: 142, padding: LAYOUT_SPACING.cardPadding, borderRadius: RADIUS.card },
  continueRow: { flexDirection: 'row', gap: SPACING.md, alignItems: 'flex-start' },
  categoryRow: { flexDirection: 'row', gap: SPACING.md, overflow: 'hidden' },
  categoryCard: { width: 118, minHeight: 88, borderRadius: RADIUS.row, padding: LAYOUT_SPACING.cardPaddingCompact, justifyContent: 'center' },
  featureRow: { flexDirection: 'row', alignItems: 'center', borderRadius: RADIUS.row, padding: LAYOUT_SPACING.cardPaddingCompact },
  featureBody: { flex: 1, gap: SPACING.xs },
  chipRow: { flexDirection: 'row', gap: SPACING.sm, flexWrap: 'wrap' },
  detailCard: { gap: SPACING.md },
  instructorRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  tabsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  objectiveCard: { gap: SPACING.sm },
  toolbar: { flexDirection: 'row', gap: SPACING.sm },
  toolbarItem: { flex: 1 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  learningCard: { gap: SPACING.sm },
  profileHero: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  statsCard: { gap: SPACING.sm },
  statsRow: { flexDirection: 'row', gap: SPACING.sm, flexWrap: 'wrap' },
  statCell: { flex: 1, minWidth: 64, alignItems: 'center', gap: SPACING.xs },
  statTile: { flex: 1, minWidth: 120, gap: SPACING.sm },
  toolsCard: { gap: SPACING.md },
  toolGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  toolCell: { width: '47%' },
  notificationRow: { flexDirection: 'row', alignItems: 'center' },
  chartCard: { gap: SPACING.md },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingVertical: SPACING.sm },
  editorBlock: { gap: SPACING.sm },
});
