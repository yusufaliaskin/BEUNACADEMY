import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { PublicQuestionDto, QuizAnswerPayload } from '@/contracts/models';
import { computeQuizRequestHash } from '@/features/assessment/domain/canonicalHash';
import { validateQuestionAnswer } from '@/features/assessment/domain/questionValidator';
import { renderDynamicQuestion } from '@/features/assessment/ui/QuizScreen';
import { createSupabasePracticeRepository } from '@/features/assessment/data/supabasePracticePort';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { createUiOperationId } from '@/features/discovery/ui/catalogUiHelpers';
import { Badge, Button, Card, EmptyState, ErrorState, Header, Icon, Progress, Screen, Skeleton, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

/**
 * Counts valid practice answers so the submit gate and its hint share one rule:
 * practice can only be submitted when every practice question has a valid answer.
 */
export function summarizePracticeProgress(
  questions: readonly PublicQuestionDto[],
  answers: Readonly<Record<string, QuizAnswerPayload>>,
): { answered: number; total: number; allAnswered: boolean } {
  const answered = questions.filter((question) => validateQuestionAnswer(question, answers[question.id]).ok).length;
  return { answered, total: questions.length, allAnswered: questions.length > 0 && answered === questions.length };
}

/**
 * Wrong-answer practice over the current quiz revision. Runs as an isolated practice
 * attempt: original receipts, lesson completion and XP stay untouched.
 */
export function QuizPracticeScreen({ quizId, attemptId }: { quizId: string; attemptId: string }) {
  const router = useRouter();
  const services = useOptionalAppServices();
  const { session } = useAuthGate();
  const repo = useMemo(() => {
    if (services?.assessment && services.assessmentExtras) {
      return createSupabasePracticeRepository({
        assessment: services.assessment,
        extras: services.assessmentExtras,
        sourceClientAttemptId: attemptId,
      });
    }
    return null;
  }, [services, attemptId]);
  const [answers, setAnswers] = useState<Record<string, QuizAnswerPayload>>({});
  const [index, setIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<{
    outcomes: readonly { questionId: string; correct: boolean; pointsAwarded: number; maxPoints: number; explanation: string | null }[];
    percent: number;
    score: number;
    maxScore: number;
  } | null>(null);
  const submitLock = useRef(false);

  const receiptQuery = useQuery({
    queryKey: ['quiz-practice', 'receipt', session?.user.id ?? null, attemptId],
    enabled: Boolean(repo && session && attemptId),
    queryFn: async () => {
      const response = await repo!.readReceipt(attemptId);
      if (!response.ok) throw response.error;
      return response.data;
    },
  });
  const quizQuery = useQuery({
    queryKey: ['quiz-practice', 'quiz', session?.user.id ?? null, quizId],
    enabled: Boolean(repo && session && quizId),
    queryFn: async () => {
      const response = await repo!.getQuiz(quizId);
      if (!response.ok) throw response.error;
      return response.data;
    },
  });

  const wrongIds = useMemo(
    () => (receiptQuery.data?.outcomes ?? []).filter((outcome) => !outcome.correct).map((outcome) => outcome.questionId),
    [receiptQuery.data],
  );
  const practiceQuestions = useMemo(() => {
    if (!quizQuery.data) return [];
    const wrongSet = new Set(wrongIds);
    return quizQuery.data.questions.filter((question) => wrongSet.has(question.id));
  }, [quizQuery.data, wrongIds]);
  const missingCount = Math.max(0, wrongIds.length - practiceQuestions.length);

  const header = <Header title="Yanlışları Tekrar Çöz" showBack onBack={() => router.back()} />;

  if (!repo || !session) {
    return (
      <Screen testID="quiz-practice-unavailable">
        {header}
        <ErrorState message="Tekrar çalışma şu anda açılamıyor. Bağlantıyı kontrol edip tekrar deneyin." />
      </Screen>
    );
  }
  if (receiptQuery.isLoading || quizQuery.isLoading) {
    return <Screen>{header}<Skeleton height={120} /><Skeleton height={200} /></Screen>;
  }
  const practiceError = (receiptQuery.error ?? quizQuery.error) as { code?: string } | null;
  if (practiceError?.code === 'NOT_FOUND') {
    return (
      <Screen testID="quiz-practice-not-found">
        {header}
        <EmptyState
          title="Sınav bulunamadı"
          description="Bu sınavın tekrar çalışması artık kullanılamıyor."
          icon="help-circle-outline"
          actionLabel="Sınav Geçmişi"
          onAction={() => router.push('/quiz-history')}
        />
      </Screen>
    );
  }
  if (receiptQuery.error || quizQuery.error) {
    return (
      <Screen>
        {header}
        <ErrorState
          message={
            (receiptQuery.error as { safeMessage?: string } | null)?.safeMessage ??
            (quizQuery.error as { safeMessage?: string } | null)?.safeMessage ??
            'Tekrar çalışma açılamadı.'
          }
          onRetry={() => {
            void receiptQuery.refetch();
            void quizQuery.refetch();
          }}
        />
      </Screen>
    );
  }
  if (wrongIds.length === 0) {
    return (
      <Screen>
        {header}
        <Card style={styles.notice}>
          <Icon name="checkmark-circle-outline" size={28} tone="success" />
          <Text variant="cardTitle">Tekrar çalışılacak yanlış yok</Text>
          <Text variant="caption" tone="secondary">Bu denemede tüm soruları doğru yanıtladınız.</Text>
          <Button label="Sonuca dön" variant="secondary" size="md" onPress={() => router.back()} />
        </Card>
      </Screen>
    );
  }
  if (practiceQuestions.length === 0) {
    return (
      <Screen>
        {header}
        <Card style={styles.notice}>
          <Icon name="alert-circle-outline" size={28} tone="warning" />
          <Text variant="cardTitle">Sınav içeriği güncellendi</Text>
          <Text variant="caption" tone="secondary">
            Eski denemedeki sorular güncel sürümde bulunamadı. Güncel değerlendirmeye geçebilirsiniz.
          </Text>
          <Button label="Güncel Sınavı Aç" variant="primary" size="md" onPress={() => router.replace(`/quiz/${quizId}` as never)} />
          <Button label="Sonuca dön" variant="ghost" size="md" onPress={() => router.back()} />
        </Card>
      </Screen>
    );
  }
  if (result) {
    const correct = result.outcomes.filter((outcome) => outcome.correct).length;
    return (
      <Screen scroll testID="quiz-practice-result">
        {header}
        <Card style={styles.notice}>
          <Text variant="cardTitle">Tekrar çalışma sonucu</Text>
          <View style={styles.statRow}>
            <View style={styles.stat}><Text variant="display" tabular>{correct}</Text><Text variant="caption" tone="secondary">Doğru</Text></View>
            <View style={styles.stat}><Text variant="display" tabular>{result.outcomes.length - correct}</Text><Text variant="caption" tone="secondary">Yanlış</Text></View>
            <View style={styles.stat}><Text variant="display" tabular>%{result.percent}</Text><Text variant="caption" tone="secondary">Başarı</Text></View>
          </View>
          <Text variant="caption" tone="secondary">
            Bu çalışma ayrı bir tekrar denemesidir; orijinal sınav sonucunuz ve ders tamamlanmanız değişmez.
          </Text>
        </Card>
        {result.outcomes.map((outcome) => (
          <Card key={outcome.questionId} style={styles.outcomeCard}>
            <View style={styles.row}>
              <Badge label={outcome.correct ? 'Doğru' : 'Yanlış'} tone={outcome.correct ? 'success' : 'danger'} />
              <Text variant="caption" tone="secondary">{outcome.pointsAwarded}/{outcome.maxPoints} puan</Text>
            </View>
            {outcome.explanation ? <Text variant="body">{outcome.explanation}</Text> : null}
          </Card>
        ))}
        <Button label="Orijinal sonuca dön" variant="secondary" size="lg" fullWidth onPress={() => router.back()} />
        <Button label="Tüm sınavı tekrar çöz" variant="primary" size="lg" fullWidth onPress={() => router.replace(`/quiz/${quizId}` as never)} />
      </Screen>
    );
  }

  const safeIndex = Math.min(index, practiceQuestions.length - 1);
  const question = practiceQuestions[safeIndex]!;
  const currentAnswer = answers[question.id];
  const currentValidation = validateQuestionAnswer(question, currentAnswer);
  const progress = summarizePracticeProgress(practiceQuestions, answers);
  const allAnswered = progress.allAnswered;

  const submit = async () => {
    if (submitLock.current || submitting || !allAnswered) return;
    submitLock.current = true;
    setSubmitting(true);
    setMessage(null);
    try {
      const questionIds = practiceQuestions.map((entry) => entry.id);
      const requestHash = computeQuizRequestHash({ quizId, quizVersion: quizQuery.data!.quiz.version, answers });
      const response = await repo.submitPracticeAttempt({
        quizId,
        clientAttemptId: createUiOperationId('quiz-practice'),
        quizVersion: quizQuery.data!.quiz.version,
        requestHash,
        answers,
        questionIds,
      });
      if (!response.ok) {
        setMessage(response.error.safeMessage);
        return;
      }
      setResult({
        outcomes: response.data.outcomes,
        percent: response.data.percent,
        score: response.data.score,
        maxScore: response.data.maxScore,
      });
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Screen scroll testID="quiz-practice-screen">
      {header}
      {missingCount > 0 ? (
        <Card style={styles.notice}>
          <Text variant="caption" tone="warning">
            {missingCount} soru güncel sürümde bulunamadı; yalnız kalan sorular tekrar çalışılıyor.
          </Text>
        </Card>
      ) : null}
      <Progress value={((safeIndex + 1) / practiceQuestions.length) * 100} label={`Soru ${safeIndex + 1} / ${practiceQuestions.length}`} />
      <Card elevated>
        <Text variant="sectionTitle">{question.prompt}</Text>
      </Card>
      {renderDynamicQuestion(
        question,
        currentAnswer,
        (payload) => setAnswers((previous) => ({ ...previous, [question.id]: payload })),
        () => setAnswers((previous) => {
          const next = { ...previous };
          delete next[question.id];
          return next;
        }),
        submitting,
      )}
      {!currentValidation.ok && currentAnswer !== undefined ? (
        <Text variant="caption" tone="warning">{currentValidation.error.safeMessage}</Text>
      ) : null}
      {message ? <Text variant="caption" tone="danger" accessibilityRole="alert">{message}</Text> : null}
      {!allAnswered ? (
        <Text variant="caption" tone="secondary" testID="quiz-practice-incomplete">
          Sonucu göndermek için tüm soruları yanıtlayın ({progress.answered}/{progress.total}).
        </Text>
      ) : null}
      <View style={styles.navRow}>
        <Button label="Önceki" variant="secondary" size="md" disabled={safeIndex === 0 || submitting} onPress={() => setIndex((value) => Math.max(0, value - 1))} />
        {safeIndex < practiceQuestions.length - 1 ? (
          <Button label="Sonraki" size="md" style={styles.flex1} onPress={() => setIndex((value) => Math.min(practiceQuestions.length - 1, value + 1))} />
        ) : null}
        <Button
          label={submitting ? 'Gönderiliyor…' : 'Cevapları Gönder'}
          size="md"
          variant={safeIndex === practiceQuestions.length - 1 ? 'primary' : 'secondary'}
          loading={submitting}
          disabled={!allAnswered || submitting}
          style={safeIndex === practiceQuestions.length - 1 ? styles.flex1 : undefined}
          onPress={() => void submit()}
          testID="quiz-practice-submit"
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  notice: { gap: SPACING.sm },
  outcomeCard: { gap: SPACING.xs },
  statRow: { flexDirection: 'row', gap: SPACING.md },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flex1: { flex: 1 },
});
