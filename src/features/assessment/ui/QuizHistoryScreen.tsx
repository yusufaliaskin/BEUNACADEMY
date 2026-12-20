import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useQuery } from '@tanstack/react-query';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import type { AppError } from '@/contracts/errors';
import type { QuizHistoryItem } from '@/features/assessment/data/supabaseQuizHistoryRepository';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { getLanguage, localeTag } from '@/localization/languageStore';
import { Badge, EmptyState, ErrorState, Header, ListRow, Screen, Skeleton, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(localeTag(getLanguage()));
}

export function QuizHistoryScreen() {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const services = useOptionalAppServices();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const repo = services?.quizHistory ?? null;
  const { isMediumOrLarger } = useWindowSizeClass();

  const query = useQuery<readonly QuizHistoryItem[], AppError>({
    queryKey: ['account', accountId ?? 'anonymous', 'quiz-history'],
    enabled: Boolean(repo && canAccessPersonalData && accountId),
    queryFn: async () => {
      const result = await repo!.list();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const showHistorySkeleton = useDelayedLoading(query.isLoading);

  const header = <Header title="Sınav Geçmişi" centerTitle showBack onBack={() => safeBack(router, '/(tabs)/my-learning')} />;

  const renderAttempt = (item: QuizHistoryItem) => (
    <ListRow
      key={item.attemptId}
      title={item.quizTitle}
      subtitle={`${item.courseTitle} · %${item.percent} · ${formatDate(item.submittedAt)}`}
      trailing={<Badge label={item.passed ? 'Geçti' : 'Kaldı'} tone={item.passed ? 'success' : 'danger'} />}
      onPress={() => router.push({
        pathname: '/quiz-history/[attemptId]',
        params: {
          attemptId: item.attemptId,
          quizId: item.quizId,
          courseId: item.courseId,
          lessonId: item.lessonId,
          quizTitle: item.quizTitle,
        },
      } as never)}
      testID={`quiz-history-item-${item.attemptId}`}
    />
  );

  if (!repo || !canAccessPersonalData || !accountId) {
    return (
      <Screen scroll maxWidth="quiz" safeBottomInset={safeBottomInset} testID="quiz-history-screen">
        {header}
        <EmptyState
          title="Sınav geçmişi için giriş yapın"
          description="Çözdüğünüz sınavların sonuçları hesabınıza bağlı olarak listelenir."
          icon="time-outline"
        />
      </Screen>
    );
  }

  return (
    <Screen scroll maxWidth="quiz" safeBottomInset={safeBottomInset} testID="quiz-history-screen">
      {header}
      {showHistorySkeleton ? (
        <View style={styles.list}>
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} height={78} radius={RADIUS.row} />
          ))}
        </View>
      ) : query.error ? (
        <ErrorState message={query.error.safeMessage} onRetry={() => void query.refetch()} />
      ) : query.data && query.data.length > 0 ? (
        isMediumOrLarger && query.data.length > 1 ? (() => {
          const attempts = query.data;
          const pairs: [QuizHistoryItem, QuizHistoryItem | null][] = [];
          for (let i = 0; i < attempts.length; i += 2) {
            pairs.push([attempts[i]!, attempts[i + 1] ?? null]);
          }
          return (
            <View style={styles.list}>
              {pairs.map(([left, right]) => (
                <View key={left.attemptId} style={styles.gridRow}>
                  <View style={styles.gridCell}>{renderAttempt(left)}</View>
                  <View style={styles.gridCell}>{right ? renderAttempt(right) : null}</View>
                </View>
              ))}
            </View>
          );
        })() : (
          <View style={styles.list}>
            {query.data.map((item) => renderAttempt(item))}
          </View>
        )
      ) : (
        <EmptyState
          title="Henüz sınav çözmediniz"
          description="Bir sınava girdiğinizde sonuçları burada görüntüleyebilirsiniz."
          icon="document-text-outline"
        />
      )}
      <Text variant="bodySmall" tone="secondary">
        Son 100 deneme gösterilir. Eski sonuçlar içerik güncellemelerinden etkilenmez.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: SPACING.sm,
  },
  gridRow: { flexDirection: 'row', gap: SPACING.md, alignItems: 'stretch' },
  gridCell: { flex: 1, minWidth: 0 },
});
