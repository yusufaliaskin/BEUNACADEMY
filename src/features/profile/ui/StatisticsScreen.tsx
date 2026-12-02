import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { UserId } from '@/contracts/models';
import { SupabaseGamificationRepository } from '@/features/gamification/data/supabaseGamificationRepository';
import {
  useProgressSummary,
  useStreakSummary,
} from '@/features/gamification/hooks/useGamification';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Header,
  ListRow,
  Screen,
  Skeleton,
  Text,
} from '@/design-system/primitives';

export interface StatisticsScreenProps {
  readonly gamificationRepo?: SupabaseGamificationRepository;
  readonly accountId?: UserId | null;
}

export function StatisticsScreen({
  gamificationRepo,
  accountId: accountIdProp,
}: StatisticsScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);

  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => gamificationRepo ?? appServices?.gamification ?? new SupabaseGamificationRepository(),
    [gamificationRepo, appServices],
  );
  const progressQuery = useProgressSummary(repo, accountId);
  const streakQuery = useStreakSummary(repo, accountId);

  const isLoading = progressQuery.isLoading || streakQuery.isLoading;
  const error = progressQuery.error ?? streakQuery.error;
  const summary = progressQuery.data;
  const streak = streakQuery.data;

  return (
    <Screen scroll contentStyle={styles.container} testID="statistics-screen">
      <Header title="İstatistikler" showBack onBack={() => router.back()} />

      {isLoading ? (
        <Card style={styles.card}>
          <Skeleton height={24} width="50%" />
          <Skeleton height={20} width="80%" />
        </Card>
      ) : error ? (
        <ErrorState
          message={error.safeMessage}
          onRetry={() => {
            void progressQuery.refetch();
            void streakQuery.refetch();
          }}
        />
      ) : summary && streak ? (
        <>
          <Card style={styles.card}>
            <View style={styles.headerRow}>
              <Text variant="sectionTitle">Doğrulanmış Özet</Text>
              <Badge label="VERIFIED" tone="success" icon="checkmark-circle" />
            </View>
            <View style={styles.grid}>
              <View style={styles.metric}>
                <Text variant="display" tabular>
                  {summary.level.totalXp}
                </Text>
                <Text variant="caption" tone="secondary">
                  Toplam XP (Seviye {summary.level.level})
                </Text>
              </View>
              <View style={styles.metric}>
                <Text variant="display" tabular>
                  {summary.totalMinutesLast30Days} dk
                </Text>
                <Text variant="caption" tone="secondary">
                  Son 30 Gün Çalışma
                </Text>
              </View>
              <View style={styles.metric}>
                <Text variant="sectionTitle" tabular>
                  {streak.currentStreak} gün
                </Text>
                <Text variant="caption" tone="secondary">
                  Güncel Seri
                </Text>
              </View>
              <View style={styles.metric}>
                <Text variant="sectionTitle" tabular>
                  {streak.longestStreak} gün
                </Text>
                <Text variant="caption" tone="secondary">
                  En Uzun Seri
                </Text>
              </View>
            </View>
          </Card>

          <Card style={styles.card}>
            <Text variant="cardTitle">Haftalık Aktivite ({streak.timezone})</Text>
            {streak.weeklyDays.length === 0 ? (
              <EmptyState
                title="Henüz haftalık aktivite yok"
                description="Ders tamamladığınızda günlük çalışma kayıtlarınız burada görünür."
              />
            ) : (
              streak.weeklyDays.map((day) => (
                <ListRow
                  key={day.id}
                  title={day.day}
                  subtitle={`${day.minutes} dk · ${day.lessonsCompleted} ders · ${day.xpEarned} XP`}
                  trailing={
                    <Badge
                      label={day.goalMet ? 'Hedef Tamam' : 'Devam'}
                      tone={day.goalMet ? 'success' : 'neutral'}
                    />
                  }
                />
              ))
            )}
          </Card>
        </>
      ) : (
        <EmptyState title="İstatistik verisi bulunamadı" />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.lg,
  },
  card: {
    gap: SPACING.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.md,
  },
  metric: {
    minWidth: '45%',
    flex: 1,
    gap: SPACING.xs,
  },
});
