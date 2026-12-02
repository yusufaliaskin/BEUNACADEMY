import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { UserId } from '@/contracts/models';
import { SupabaseGamificationRepository } from '@/features/gamification/data/supabaseGamificationRepository';
import {
  useAchievements,
  useMissions,
  useProgressSummary,
  useXpLedger,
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
  Progress,
  Screen,
  Skeleton,
  Text,
} from '@/design-system/primitives';

export interface AchievementsScreenProps {
  readonly gamificationRepo?: SupabaseGamificationRepository;
  readonly accountId?: UserId | null;
}

export function AchievementsScreen({
  gamificationRepo,
  accountId: accountIdProp,
}: AchievementsScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);

  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => gamificationRepo ?? appServices?.gamification ?? new SupabaseGamificationRepository(),
    [gamificationRepo, appServices],
  );

  const progressQuery = useProgressSummary(repo, accountId);
  const missionsQuery = useMissions(repo, accountId);
  const achievementsQuery = useAchievements(repo, accountId);
  const ledgerQuery = useXpLedger(repo, accountId, { limit: 10 });

  const isLoading = progressQuery.isLoading || achievementsQuery.isLoading;
  const error = progressQuery.error ?? achievementsQuery.error;
  const summary = progressQuery.data;
  const achievements = achievementsQuery.data ?? [];
  const missions = missionsQuery.data ?? [];
  const ledger = ledgerQuery.data?.items ?? [];

  return (
    <Screen scroll contentStyle={styles.container} testID="achievements-screen">
      <Header title="Başarımlar & XP" showBack onBack={() => router.back()} />

      {isLoading ? (
        <Card style={styles.card}>
          <Skeleton height={24} width="60%" />
          <Skeleton height={16} width="80%" />
        </Card>
      ) : error ? (
        <ErrorState
          message={error.safeMessage}
          onRetry={() => {
            void progressQuery.refetch();
            void achievementsQuery.refetch();
          }}
        />
      ) : (
        <>
          {summary ? (
            <Card style={styles.card}>
              <View style={styles.topRow}>
                <View>
                  <Text variant="display" tabular>
                    {summary.level.totalXp} XP
                  </Text>
                  <Text variant="caption" tone="secondary">
                    Seviye {summary.level.level} · {summary.level.title}
                  </Text>
                </View>
                <Badge label="VERIFIED" tone="success" icon="checkmark-circle" />
              </View>
              <Text variant="caption" tone="success">
                Sunucu tarafından doğrulandı · Güncel seri: {summary.streak.currentStreak} gün
              </Text>
            </Card>
          ) : null}

          <Card style={styles.card}>
            <Text variant="cardTitle">Hedefler & Görevler</Text>
            {missions.length === 0 ? (
              <Text variant="caption" tone="secondary">
                Şu anda aktif görev bulunmuyor.
              </Text>
            ) : (
              missions.map((mission) => {
                const current = mission.progress?.progress ?? 0;
                const percent = mission.target > 0 ? (current / mission.target) * 100 : 0;
                return (
                  <View key={mission.id} style={styles.missionItem}>
                    <View style={styles.missionHeader}>
                      <Text variant="body">{mission.title}</Text>
                      <Badge label={`+${mission.xpReward} XP`} tone="accent" />
                    </View>
                    <Progress value={percent} label={`${current} / ${mission.target}`} />
                  </View>
                );
              })
            )}
          </Card>

          <Card style={styles.card}>
            <Text variant="cardTitle">Rozetler</Text>
            {achievements.length === 0 ? (
              <EmptyState title="Henüz rozet bulunmuyor" />
            ) : (
              achievements.map((ach) => {
                const unlocked = Boolean(ach.unlockedAt);
                return (
                  <ListRow
                    key={ach.id}
                    title={ach.title}
                    subtitle={ach.description ?? `+${ach.xpReward} XP`}
                    trailing={
                      <Badge
                        label={unlocked ? 'Açıldı' : 'Kilitli'}
                        tone={unlocked ? 'success' : 'neutral'}
                        icon={unlocked ? 'checkmark-circle' : 'lock-closed-outline'}
                      />
                    }
                  />
                );
              })
            )}
          </Card>

          <Card style={styles.card}>
            <Text variant="cardTitle">Son XP Hareketleri</Text>
            {ledger.length === 0 ? (
              <Text variant="caption" tone="secondary">
                Henüz XP kaydı bulunmuyor.
              </Text>
            ) : (
              ledger.map((tx) => (
                <ListRow
                  key={tx.id}
                  title={tx.reason ?? tx.eventKey}
                  subtitle={tx.createdAt}
                  trailing={<Badge label={`+${tx.amount} XP`} tone="success" />}
                />
              ))
            )}
          </Card>
        </>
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
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  missionItem: {
    gap: SPACING.xs,
  },
  missionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
