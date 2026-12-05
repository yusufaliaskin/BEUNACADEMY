import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import { Card, EmptyState, ErrorState, Header, Screen, Skeleton } from '@/design-system/primitives';
import { CourseCard } from '@/design-system/learning';
import { SupabaseCourseLikeRepository } from '../data/supabaseCourseLikeRepository';
import { useLikedCourses } from '../providers/CourseLikeProvider';

export function LikedCoursesScreen() {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = session?.user.id ?? null;
  const repo = useMemo(() => new SupabaseCourseLikeRepository(), []);
  const query = useLikedCourses(repo, accountId);

  return (
    <Screen scroll contentStyle={styles.container} testID="liked-courses-screen">
      <Header title="Beğenilen Kurslar" showBack onBack={() => router.back()} />
      {!accountId ? (
        <ErrorState message="Beğenilen kursları görmek için oturum açın." />
      ) : query.isLoading ? (
        <Card style={styles.card}>
          <Skeleton height={92} />
          <Skeleton height={92} />
          <Skeleton height={92} />
        </Card>
      ) : query.isError ? (
        <ErrorState message={query.error.safeMessage} onRetry={() => void query.refetch()} />
      ) : (query.data ?? []).length === 0 ? (
        <EmptyState
          title="Beğenilen kurs yok"
          description="Kurs kartlarındaki kalp simgesiyle beğendiğiniz kurslar burada listelenir."
          icon="heart-outline"
          actionLabel="Kursları Keşfet"
          onAction={() => router.push('/(tabs)/explore')}
          testID="liked-courses-empty"
        />
      ) : (
        <View style={styles.list}>
          {(query.data ?? []).map((course) => (
            <CourseCard
              key={course.id}
              courseId={course.id}
              variant="list"
              title={course.title}
              categoryName={course.categoryName}
              categorySlug={course.categoryName}
              difficultyLabel={undefined}
              coverUrl={course.coverUrl}
              estimatedMinutes={course.estimatedMinutes}
              onPress={() => router.push(`/course/${course.slug}`)}
              testID={`liked-course-${course.id}`}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  list: { gap: SPACING.md },
});
