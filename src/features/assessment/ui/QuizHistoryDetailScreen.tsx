import React from 'react';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useQuery } from '@tanstack/react-query';
import type { VerifiedQuizReceipt } from '@/contracts/models';
import { QuizResultScreen } from '@/features/assessment/ui/QuizResultScreen';
import { getDefaultAssessmentRepo } from '@/features/learning/ui/learningUiHelpers';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { ErrorState, Header, Screen, Skeleton } from '@/design-system/primitives';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { summarizeReceiptOutcomes } from '@/features/assessment/domain/receiptPresentation';

/** Read-only replay of a stored quiz receipt; never re-submits or re-grades. */
export function QuizHistoryDetailScreen({ attemptId, quizId, courseId, lessonId, quizTitle }: {
  readonly attemptId: string;
  readonly quizId: string;
  readonly courseId: string;
  readonly lessonId: string;
  readonly quizTitle: string;
}) {
  const router = useRouter();
  const services = useOptionalAppServices();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const repo = services?.assessment ?? getDefaultAssessmentRepo();

  const query = useQuery<VerifiedQuizReceipt | null, Error>({
    queryKey: ['account', accountId ?? 'anonymous', 'quiz-history', 'receipt', attemptId],
    enabled: Boolean(canAccessPersonalData && accountId && attemptId),
    queryFn: async () => {
      const result = await repo.readReceipt(attemptId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const showReceiptSkeleton = useDelayedLoading(query.isLoading);

  if (showReceiptSkeleton) {
    return (
      <Screen maxWidth="quiz" testID="quiz-history-detail-loading">
        <Header title="Sınav Sonucu" centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
        <Skeleton height={180} />
      </Screen>
    );
  }

  if (query.error || !query.data) {
    const isNotFound = !query.error || (query.error as { code?: string }).code === 'NOT_FOUND';
    return (
      <Screen maxWidth="quiz" testID="quiz-history-detail-error">
        <Header title="Sınav Sonucu" centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
        <ErrorState
          title={isNotFound ? 'Sonuç bulunamadı' : 'Sonuç yüklenemedi'}
          message={(query.error as { safeMessage?: string } | null)?.safeMessage ?? query.error?.message ?? 'Bu deneme kaydına ulaşılamadı.'}
          onRetry={isNotFound ? undefined : () => void query.refetch()}
        />
      </Screen>
    );
  }

  const receipt = query.data;
  return (
    <QuizResultScreen
      quizId={quizId}
      quizTitle={quizTitle}
      state="VERIFIED"
      clientAttemptId={receipt.clientAttemptId}
      receipt={receipt}
      courseId={courseId}
      lessonId={lessonId || undefined}
      assessmentRepo={repo}
      accountIdOverride={accountId}
      onRetake={() => router.push(`/quiz/${quizId}` as never)}
      onPracticeWrong={summarizeReceiptOutcomes(receipt.outcomes).canPracticeWrong
        ? () => router.push({ pathname: '/quiz/[id]/practice', params: { id: quizId, attemptId } } as never)
        : undefined}
      onBackToLesson={lessonId
        ? () => router.push({ pathname: '/lesson/[id]', params: { id: lessonId, courseId } } as never)
        : undefined}
    />
  );
}
