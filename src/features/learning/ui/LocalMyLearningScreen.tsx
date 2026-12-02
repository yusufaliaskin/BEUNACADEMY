import React, { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import type { UserId } from '@/contracts/models';
import type { LocalLearningHttpPort } from '@/features/learning/data/localLearningHttpRepository';
import { GuestAuthSheet } from '@/components/GuestAuthSheet';
import { CourseCard } from '@/design-system/learning/CourseCard';
import { Icon, type IconName } from '@/design-system/primitives/Icon';
import { Card, EmptyState, ErrorState, Header, Screen, Segment, Skeleton, Text } from '@/design-system/primitives';
import { useTabBarInset } from '@/design-system/navigation';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';

function QuickLink({ icon, label, accessibilityLabel, onPress, testID }: {
  readonly icon: IconName;
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly onPress: () => void;
  readonly testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.quickLink,
        { backgroundColor: colors.surfaceMuted, opacity: pressed ? 0.82 : 1 },
      ]}
    >
      <Icon name={icon} size={20} tone="primary" />
      <Text variant="caption" numberOfLines={1} align="center">
        {label}
      </Text>
    </Pressable>
  );
}

export function LocalMyLearningScreen({ localLearning, accountId }: { localLearning: LocalLearningHttpPort; accountId: UserId | null }) {
  const router = useRouter();
  const [gateVisible, setGateVisible] = useState(false);
  const [tab, setTab] = useState<'ongoing' | 'completed'>('ongoing');
  const { tabBarHeight, safeBottomInset, scrollBottomPadding } = useTabBarInset();
  const query = useQuery({
    queryKey: ['account', accountId, 'local', 'enrollments'], enabled: Boolean(accountId),
    queryFn: async () => { const result = await localLearning.listEnrollments(); if (!result.ok) throw result.error; return result.data; },
  });
  const items = query.data?.items ?? [];
  const isCompleted = (item: (typeof items)[number]) => item.enrollment.status === 'completed' || item.progress.percent === 100;
  const completedCount = items.filter(isCompleted).length;
  const ongoingCount = items.length - completedCount;
  const completedLessons = items.reduce((sum, item) => sum + item.progress.completedLessons, 0);
  const visibleItems = items.filter((item) => (tab === 'completed' ? isCompleted(item) : !isCompleted(item)));
  return <Screen scroll={false} tabBarHeight={tabBarHeight} safeBottomInset={safeBottomInset} testID="tab-slot-my-learning">
    <Header title="Öğrenimim" />
    {!accountId ? <View style={{ flex: 1 }}>
      <EmptyState title="Öğrenimleriniz hesabınıza bağlıdır" description="Kursa katıldığınızda ilerlemeniz burada listelenir. Görmek için giriş yapın." icon="book-outline" actionLabel="Giriş Yap" onAction={() => setGateVisible(true)} testID="local-my-learning-guest" />
    </View> : query.isLoading ? <View testID="local-my-learning-loading"><Skeleton height={88} /><Skeleton height={88} /></View> : query.error ? <ErrorState message={(query.error as { safeMessage?: string }).safeMessage ?? 'Öğrenimler yüklenemedi.'} onRetry={() => void query.refetch()} /> :
      <>
        <Card style={{ gap: 12, marginBottom: 16 }}>
          <View style={{ flexDirection: 'row' }}>
            {[{ value: ongoingCount, label: 'Devam eden' }, { value: completedCount, label: 'Tamamlanan' }, { value: completedLessons, label: 'Tamamlanan ders' }].map((stat) => (
              <View key={stat.label} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
                <Text variant="display" tabular>{stat.value}</Text>
                <Text variant="caption" tone="secondary">{stat.label}</Text>
              </View>
            ))}
          </View>
          <Segment
            options={[{ value: 'ongoing', label: 'Devam Edenler' }, { value: 'completed', label: 'Tamamlananlar' }]}
            value={tab}
            onChange={(value) => setTab(value as 'ongoing' | 'completed')}
            testID="my-learning-segment"
          />
          <View style={styles.quickLinksRow}>
            <QuickLink icon="map-outline" label="Yollar" accessibilityLabel="Öğrenme Yollarım" onPress={() => router.push('/learning-paths' as never)} testID="my-learning-paths" />
            <QuickLink icon="time-outline" label="Sınavlar" accessibilityLabel="Sınav Geçmişi" onPress={() => router.push('/quiz-history' as never)} testID="my-learning-quiz-history" />
            <QuickLink icon="construct-outline" label="Projeler" accessibilityLabel="Mini Projelerim" onPress={() => router.push('/projects' as never)} testID="my-learning-projects" />
          </View>
        </Card>
        <FlatList data={visibleItems} keyExtractor={(item) => item.enrollment.id} contentContainerStyle={{ gap: 12, paddingBottom: scrollBottomPadding }}
          renderItem={({ item }) => <CourseCard variant="list" title={item.course.title} categoryName={item.lastLesson?.title ?? item.course.category.name}
            estimatedMinutes={item.course.estimatedMinutes} progressPercent={item.progress.percent} testID={`local-my-learning-course-${item.course.id}`}
            onPress={() => isCompleted(item) ? router.push(`/course/${item.course.id}/completed` as never) : item.lastLesson ? router.push({ pathname: '/lesson/[id]', params: { id: item.lastLesson.id, courseId: item.course.id } }) : router.push(`/course/${item.course.slug}`)} />}
          ListEmptyComponent={<EmptyState title={tab === 'completed' ? 'Tamamlanan kurs yok' : 'Devam eden kurs yok'} description={tab === 'completed' ? 'Bir kursu tamamladığınızda burada görünür.' : 'Bir kursa katıldığınızda öğreniminiz burada görünür.'} icon="book-outline" />} />
      </>}
    <GuestAuthSheet visible={gateVisible} onClose={() => setGateVisible(false)} pendingPath="/(tabs)/my-learning" testID="my-learning-auth-sheet" />
  </Screen>;
}

const styles = StyleSheet.create({
  quickLinksRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  quickLink: {
    flex: 1,
    minHeight: 68,
    borderRadius: RADIUS.row,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.xs,
    paddingVertical: SPACING.sm,
  },
});
