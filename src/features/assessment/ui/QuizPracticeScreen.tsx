import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInLeft, FadeInRight, FadeOutLeft, FadeOutRight } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useQuery } from '@tanstack/react-query';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import type { PublicQuestionDto, QuizAnswerPayload } from '@/contracts/models';
import { computeQuizRequestHash } from '@/features/assessment/domain/canonicalHash';
import { validateQuestionAnswer } from '@/features/assessment/domain/questionValidator';
import { summarizeReceiptOutcomes } from '@/features/assessment/domain/receiptPresentation';
import { renderDynamicQuestion } from '@/features/assessment/ui/QuizScreen';
import { createSupabasePracticeRepository } from '@/features/assessment/data/supabasePracticePort';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useTheme } from '@/providers/ThemeProvider';
import { createUiOperationId } from '@/features/discovery/ui/catalogUiHelpers';
import { Badge, Button, Card, Divider, EmptyState, ErrorState, Header, Icon, Progress, SafeKeyboardContainer, Screen, Skeleton, Text } from '@/design-system/primitives';
import { BORDER_WIDTH, MOTION_DURATION, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useMotionConfig } from '@/design-system/motion';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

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
  const safeBottomInset = useSafeBottomInset();
  const metrics = useWindowSizeClass();
  const { reduceMotion } = useMotionConfig();
  const { colors } = useTheme();
  const services = useOptionalAppServices();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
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
  const [questionDirection, setQuestionDirection] = useState<1 | -1>(1);
  const [submitting, setSubmitting] = useState(false);
  const [retryPending, setRetryPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<{
    outcomes: readonly { questionId: string; correct: boolean; pointsAwarded: number; maxPoints: number; explanation: string | null }[];
    percent: number;
    score: number;
    maxScore: number;
  } | null>(null);
  const submitLock = useRef(false);
  // One client attempt id per practice session: a retry after a mid-flight failure must
  // resume the same server-side practice attempt instead of starting a second one.
  const [clientAttemptId, setClientAttemptId] = useState(() => createUiOperationId('quiz-practice'));
  const lockedSubmission = useRef<{ answers: Record<string, QuizAnswerPayload>; requestHash: string } | null>(null);

  const receiptQuery = useQuery({
    queryKey: ['account', accountId ?? 'anonymous', 'quiz-practice', 'receipt', attemptId],
    enabled: Boolean(repo && canAccessPersonalData && accountId && attemptId),
    queryFn: async () => {
      const response = await repo!.readReceipt(attemptId);
      if (!response.ok) throw response.error;
      return response.data;
    },
  });
  const quizQuery = useQuery({
    queryKey: ['account', accountId ?? 'anonymous', 'quiz-practice', 'quiz', quizId],
    enabled: Boolean(repo && canAccessPersonalData && accountId && quizId),
    queryFn: async () => {
      const response = await repo!.getQuiz(quizId);
      if (!response.ok) throw response.error;
      return response.data;
    },
  });

  const showSkeleton = useDelayedLoading(receiptQuery.isLoading || quizQuery.isLoading);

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

  const header = <Header title="Yanlışları Tekrar Çöz" centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />;

  if (!accountId || !canAccessPersonalData) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-practice-screen">
        <Screen maxWidth="quiz" testID="quiz-practice-signin">
          {header}
          <ErrorState
            message="Devam etmek için kurumsal hesabınızla oturum açın."
            actionLabel="Giriş Yap"
            onAction={() => router.push('/(auth)/login')}
          />
        </Screen>
      </View>
    );
  }
  if (!repo) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-practice-screen">
        <Screen maxWidth="quiz" testID="quiz-practice-unavailable">
          {header}
          <ErrorState
            message="Tekrar çalışma açılamadı."
            actionLabel="Sınav Geçmişi"
            onAction={() => router.push('/quiz-history')}
          />
        </Screen>
      </View>
    );
  }
  if (showSkeleton && (!receiptQuery.data || !quizQuery.data)) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-practice-screen">
        <Screen maxWidth="quiz">
          {header}
          <Skeleton height={120} radius={RADIUS.card} />
          <Skeleton height={200} radius={RADIUS.card} />
        </Screen>
      </View>
    );
  }
  const practiceError = (receiptQuery.error ?? quizQuery.error) as { code?: string } | null;
  if (practiceError?.code === 'NOT_FOUND') {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-practice-screen">
        <Screen maxWidth="quiz" testID="quiz-practice-not-found">
          {header}
          <EmptyState
            title="Sınav bulunamadı"
            description="Bu sınavın tekrar çalışması artık kullanılamıyor."
            icon="help-circle-outline"
            actionLabel="Sınav Geçmişi"
            onAction={() => router.push('/quiz-history')}
          />
        </Screen>
      </View>
    );
  }
  if (receiptQuery.error || quizQuery.error) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-practice-screen">
        <Screen maxWidth="quiz">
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
      </View>
    );
  }
  if (receiptQuery.data && summarizeReceiptOutcomes(receiptQuery.data.outcomes).correct === null) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-practice-screen">
        <Screen maxWidth="quiz">
          {header}
          <EmptyState title="Soru ayrıntıları mevcut değil" description="Bu sonuç için yanlış sorularla tekrar çalışma başlatılamıyor."
            icon="document-text-outline" actionLabel="Sınav Geçmişi" onAction={() => router.push('/quiz-history')} />
        </Screen>
      </View>
    );
  }
  if (wrongIds.length === 0) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-practice-screen">
        <Screen maxWidth="quiz">
          {header}
          <Card style={styles.notice}>
            <Icon name="checkmark-circle-outline" size={28} tone="success" />
            <Text variant="cardTitle">Tekrar çalışılacak yanlış yok</Text>
            <Text variant="caption" tone="secondary">Bu denemede tüm soruları doğru yanıtladınız.</Text>
            <Button label="Sonuca dön" variant="secondary" size="md" onPress={() => safeBack(router, '/quiz-history')} />
          </Card>
        </Screen>
      </View>
    );
  }
  if (practiceQuestions.length === 0) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-practice-screen">
        <Screen maxWidth="quiz">
          {header}
          <Card style={styles.notice}>
            <Icon name="alert-circle-outline" size={28} tone="warning" />
            <Text variant="cardTitle">Sınav içeriği güncellendi</Text>
            <Text variant="caption" tone="secondary">
              Eski denemedeki sorular güncel sürümde bulunamadı. Güncel değerlendirmeye geçebilirsiniz.
            </Text>
            <Button label="Güncel Sınavı Aç" variant="primary" size="md" onPress={() => router.replace(`/quiz/${quizId}` as never)} />
            <Button label="Sonuca dön" variant="ghost" size="md" onPress={() => safeBack(router, '/quiz-history')} />
          </Card>
        </Screen>
      </View>
    );
  }
  if (result) {
    const outcomeSummary = summarizeReceiptOutcomes(result.outcomes);
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-practice-screen">
        <Screen scroll maxWidth="quiz" safeBottomInset={safeBottomInset} testID="quiz-practice-result">
          {header}
          <Card elevated style={styles.notice}>
            <Text variant="cardTitle">Tekrar çalışma sonucu</Text>
            <View style={styles.statRow}>
              {outcomeSummary.correct !== null && outcomeSummary.incorrect !== null ? <><View style={[styles.stat, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
                <Text variant="display" tone="success" tabular>{outcomeSummary.correct}</Text>
                <Text variant="caption" tone="secondary">Doğru</Text>
              </View>
              <View style={[styles.stat, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
                <Text variant="display" tone="danger" tabular>{outcomeSummary.incorrect}</Text>
                <Text variant="caption" tone="secondary">Yanlış</Text>
              </View></> : <Text variant="bodySmall" tone="secondary">Soru ayrıntıları mevcut değil.</Text>}
              <View style={[styles.stat, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
                <Text variant="display" tabular>%{result.percent}</Text>
                <Text variant="caption" tone="secondary">Başarı</Text>
              </View>
            </View>
            <Text variant="caption" tone="secondary">
              Bu çalışma ayrı bir tekrar denemesidir; orijinal sınav sonucunuz ve ders tamamlanmanız değişmez.
            </Text>
          </Card>
          {outcomeSummary.correct !== null ? result.outcomes.map((outcome, outcomeIdx) => (
            <Card key={outcome.questionId} style={styles.outcomeCard}>
              <View style={styles.row}>
                <Text variant="label">Soru {outcomeIdx + 1}</Text>
                <Badge label={outcome.correct ? 'Doğru' : 'Yanlış'} tone={outcome.correct ? 'success' : 'danger'} />
              </View>
              <Text variant="caption" tone="secondary" tabular>{outcome.pointsAwarded}/{outcome.maxPoints} puan</Text>
              {outcome.explanation ? (
                <>
                  <Divider />
                  <Text variant="bodySmall" tone="secondary">{outcome.explanation}</Text>
                </>
              ) : null}
            </Card>
          )) : null}
          <Button label="Orijinal sonuca dön" variant="secondary" size="lg" fullWidth onPress={() => safeBack(router, '/quiz-history')} />
          <Button label="Tüm sınavı tekrar çöz" variant="primary" size="lg" fullWidth onPress={() => router.replace(`/quiz/${quizId}` as never)} />
        </Screen>
      </View>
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
      const submission = lockedSubmission.current ?? {
        answers,
        requestHash: computeQuizRequestHash({ quizId, quizVersion: quizQuery.data!.quiz.version, answers }),
      };
      lockedSubmission.current = submission;
      const response = await repo.submitPracticeAttempt({
        quizId,
        clientAttemptId,
        quizVersion: quizQuery.data!.quiz.version,
        requestHash: submission.requestHash,
        answers: submission.answers,
        questionIds,
      });
      if (!response.ok) {
        setMessage(response.error.safeMessage);
        if (response.error.retryable) setRetryPending(true);
        else {
          lockedSubmission.current = null;
          setClientAttemptId(createUiOperationId('quiz-practice'));
        }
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

  const isCompactPhone = metrics.width < 430;
  const footerBottomPad = Math.max(safeBottomInset, SPACING.md);
  const scrollBottomClearance = footerBottomPad + Math.max(44, getMinTouchTarget()) + SPACING.xxxl;

  return (
    <SafeKeyboardContainer>
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-practice-screen">
        <View style={styles.scrollRegion}>
          <Screen scroll maxWidth="quiz" edges={['top', 'left', 'right']} safeBottomInset={scrollBottomClearance}>
            {header}
            {missingCount > 0 ? (
              <Card style={styles.notice}>
                <Text variant="caption" tone="warning">
                  {missingCount} soru güncel sürümde bulunamadı; yalnız kalan sorular tekrar çalışılıyor.
                </Text>
              </Card>
            ) : null}
            <Progress value={((safeIndex + 1) / practiceQuestions.length) * 100} label={`Soru ${safeIndex + 1} / ${practiceQuestions.length}`} />
            <Animated.View
              key={question.id}
              style={styles.questionBlock}
              entering={
                reduceMotion
                  ? undefined
                  : (questionDirection === 1 ? FadeInRight : FadeInLeft).duration(
                      MOTION_DURATION.contentReveal.default,
                    )
              }
              exiting={
                reduceMotion
                  ? undefined
                  : (questionDirection === 1 ? FadeOutLeft : FadeOutRight).duration(
                      MOTION_DURATION.press.max,
                    )
              }
            >
              <Card elevated style={styles.notice}>
                <Text variant="sectionTitle" style={styles.questionPrompt}>{question.prompt}</Text>
              </Card>
              {renderDynamicQuestion(
                question,
                currentAnswer,
                (payload) => { if (!retryPending) setAnswers((previous) => ({ ...previous, [question.id]: payload })); },
                () => { if (!retryPending) setAnswers((previous) => {
                  const next = { ...previous };
                  delete next[question.id];
                  return next;
                }); },
                submitting || retryPending,
              )}
            </Animated.View>
            {!currentValidation.ok && currentAnswer !== undefined ? (
              <Text variant="caption" tone="warning">{currentValidation.error.safeMessage}</Text>
            ) : null}
            {message ? <Text variant="caption" tone="danger" accessibilityRole="alert">{message}</Text> : null}
            {!allAnswered ? (
              <Text variant="caption" tone="secondary" testID="quiz-practice-incomplete">
                Sonucu göndermek için tüm soruları yanıtlayın ({progress.answered}/{progress.total}).
              </Text>
            ) : null}
          </Screen>
        </View>

        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: colors.surfaceElevated,
              borderTopColor: colors.border.subtle,
              paddingBottom: footerBottomPad,
              paddingHorizontal: metrics.gutter,
            },
          ]}
        >
          <View style={[styles.bottomBarInner, { maxWidth: metrics.quizMaxWidth }, isCompactPhone && styles.compactFooter]}>
            <Button
              label="Önceki"
              variant="secondary"
              size="md"
              leadingIcon={isCompactPhone ? undefined : 'chevron-back'}
              disabled={safeIndex === 0 || submitting || retryPending}
              style={isCompactPhone ? styles.flex1 : undefined}
              onPress={() => {
                setQuestionDirection(-1);
                setIndex((value) => Math.max(0, value - 1));
              }}
            />
            {safeIndex < practiceQuestions.length - 1 ? (
              <Button
                label="Sonraki"
                size="md"
                trailingIcon={isCompactPhone ? undefined : 'chevron-forward'}
                style={styles.flex1}
                disabled={retryPending}
                onPress={() => {
                  setQuestionDirection(1);
                  setIndex((value) => Math.min(practiceQuestions.length - 1, value + 1));
                }}
              />
            ) : null}
            <Button
              label={submitting ? 'Gönderiliyor…' : 'Cevapları Gönder'}
              size="md"
              variant={safeIndex === practiceQuestions.length - 1 ? 'primary' : 'secondary'}
              loading={submitting}
              disabled={!allAnswered || submitting}
              style={isCompactPhone ? styles.fullWidth : safeIndex === practiceQuestions.length - 1 ? styles.flex1 : undefined}
              onPress={() => void submit()}
              testID="quiz-practice-submit"
            />
          </View>
        </View>
      </View>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollRegion: { flex: 1, minHeight: 0, overflow: 'hidden' },
  notice: { gap: SPACING.sm },
  questionBlock: { gap: SPACING.md },
  questionPrompt: { flexShrink: 1 },
  outcomeCard: { gap: SPACING.sm },
  statRow: { flexDirection: 'row', gap: SPACING.sm },
  stat: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.hairline,
    gap: SPACING.xs,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  bottomBar: {
    paddingTop: SPACING.md,
    borderTopWidth: BORDER_WIDTH.hairline,
  },
  bottomBarInner: {
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  compactFooter: { flexWrap: 'wrap' },
  fullWidth: { width: '100%' },
  flex1: { flex: 1, minWidth: 0 },
});
