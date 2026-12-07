import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import type { AppError } from '@/contracts/errors';
import type { QuizHistoryItem } from '@/features/assessment/data/supabaseQuizHistoryRepository';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { getLanguage, localeTag } from '@/localization/languageStore';
import { Badge, EmptyState, ErrorState, Header, ListRow, Screen, Skeleton, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';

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

  const query = useQuery<readonly QuizHistoryItem[], AppError>({
    queryKey: ['account', accountId ?? 'anonymous', 'quiz-history'],
    enabled: Boolean(repo && canAccessPersonalData && accountId),
    queryFn: async () => {
      const result = await repo!.list();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const header = <Header title="Sınav Geçmişi" centerTitle showBack onBack={() => router.back()} />;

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
      {query.isLoading ? (
        <View style={styles.list}>
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} height={78} radius={RADIUS.row} />
          ))}
        </View>
      ) : query.error ? (
        <ErrorState message={query.error.safeMessage} onRetry={() => void query.refetch()} />
      ) : query.data && query.data.length > 0 ? (
        <View style={styles.list}>
          {query.data.map((item) => (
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
          ))}
        </View>
      ) : (
        <EmptyState
          title="Henüz sınav çözmediniz"
          description="Bir sınava girdiğinizde sonuçları burada görüntüleyebilirsiniz."
          icon="document-text-outline"
        />
      )}
      <Text variant="caption" tone="muted">
        Son 100 deneme gösterilir. Eski sonuçlar içerik güncellemelerinden etkilenmez.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: SPACING.sm,
  },
});
