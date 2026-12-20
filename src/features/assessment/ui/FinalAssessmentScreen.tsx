import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInLeft, FadeInRight, FadeOutLeft, FadeOutRight } from 'react-native-reanimated';
import { getLanguage, localeTag } from '@/localization/languageStore';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { DraftPersistenceBanner } from '@/features/offline/ui/DraftPersistenceBanner';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import type {
  CourseId,
  FinalAssessmentDetailDto,
  FinalAttemptReceiptDto,
  IsoUtcTimestamp,
  PublicQuestionDto,
  QuizAnswerPayload,
  UserId,
} from '@/contracts/models';
import type { FinalAssessmentPort } from '@/contracts/repositories';
import { validateQuestionAnswer } from '@/features/assessment/domain/questionValidator';
import { summarizeReceiptOutcomes } from '@/features/assessment/domain/receiptPresentation';
import { computeQuizRequestHash } from '@/features/assessment/domain/canonicalHash';
import { renderDynamicQuestion } from '@/features/assessment/ui/QuizScreen';
import { createUiOperationId } from '@/features/discovery/ui/catalogUiHelpers';
import {
  Badge,
  Button,
  Card,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  Progress,
  SafeKeyboardContainer,
  Screen,
  Skeleton,
  Text,
} from '@/design-system/primitives';
import { BORDER_WIDTH, MOTION_DURATION, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useMotionConfig } from '@/design-system/motion';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useTheme } from '@/providers/ThemeProvider';
import { createSupabaseFinalPort } from '@/features/assessment/data/supabaseFinalPort';

type Phase = 'start' | 'taking' | 'result';

function finalRepoOf(
  services: ReturnType<typeof useOptionalAppServices>,
  courseId: string,
  accountId: string | null,
): FinalAssessmentPort | null {
  if (services?.assessmentExtras && accountId) {
    return createSupabaseFinalPort({
      extras: services.assessmentExtras,
      courseId,
      accountId: accountId as never,
      draftPort: services.draftPort,
    });
  }
  return null;
}

function isAnswered(question: PublicQuestionDto, answer: QuizAnswerPayload | undefined): boolean {
  return answer !== undefined && validateQuestionAnswer(question, answer).ok;
}

/** Course final assessment: start, resume, seven-type questions, submit, result and history. */
export function FinalAssessmentScreen({ courseId, finalPort }: { courseId: CourseId; finalPort?: FinalAssessmentPort | null }) {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const metrics = useWindowSizeClass();
  const { reduceMotion } = useMotionConfig();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const services = useOptionalAppServices();
  const { accountId: scopedAccountId, canAccessPersonalData } = usePersonalAccountScope();
  const accountId: UserId | null = canAccessPersonalData ? scopedAccountId : null;
  const repo = finalPort ?? finalRepoOf(services, courseId, accountId);

  const [phase, setPhase] = useState<Phase>('start');
  const [answers, setAnswers] = useState<Record<string, QuizAnswerPayload>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [questionDirection, setQuestionDirection] = useState<1 | -1>(1);
  const [receipt, setReceipt] = useState<FinalAttemptReceiptDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [retryPending, setRetryPending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [draftBannerState, setDraftBannerState] = useState<'write_failed' | 'quarantined' | null>(null);
  const [historyLoadingId, setHistoryLoadingId] = useState<string | null>(null);
  // One client attempt id per final attempt: a retry after a mid-flight failure must resume
  // the same server-side attempt instead of creating a second graded attempt.
  const [clientAttemptId, setClientAttemptId] = useState(() => createUiOperationId('final-submit'));
  const mountedRef = useRef(true);

  useEffect(() => () => { mountedRef.current = false; }, []);

  const detailQuery = useQuery({
    queryKey: ['account', accountId ?? 'anonymous', 'final', courseId],
    enabled: canAccessPersonalData && Boolean(accountId && repo && courseId),
    queryFn: async () => {
      const result = await repo!.getCourseFinal(courseId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const historyQuery = useQuery({
    queryKey: ['account', accountId ?? 'anonymous', 'final-attempts'],
    enabled: canAccessPersonalData && Boolean(accountId && repo),
    queryFn: async () => {
      const result = await repo!.listMyFinalAttempts();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const detail: FinalAssessmentDetailDto | null = detailQuery.data ?? null;
  const showDetailSkeleton = useDelayedLoading(detailQuery.isLoading);
  const showHistorySkeleton = useDelayedLoading(historyQuery.isLoading);
  const finalId = detail?.final.id ?? null;
  const draftQuery = useQuery({
    queryKey: ['account', accountId ?? 'anonymous', 'final-draft', finalId, detail?.final.version ?? 0],
    enabled: canAccessPersonalData && Boolean(accountId && repo && finalId && detail),
    queryFn: async () => {
      if (!repo || !finalId || !detail) return null;
      const result = await repo.loadDraft?.(finalId, detail.final.version);
      if (result && !result.ok) {
        setDraftBannerState(result.error.causeCode === 'DRAFT_QUARANTINED' ? 'quarantined' : 'write_failed');
      }
      return result && result.ok ? result.data : null;
    },
  });

  const submitMutation = useMutation({
    mutationFn: async (input: { answers: Record<string, QuizAnswerPayload> }) => {
      if (!repo || !detail) throw new Error('Final değerlendirmesi açılamadı.');
      const requestHash = computeQuizRequestHash({
        quizId: detail.final.id,
        quizVersion: detail.final.version,
        answers: input.answers,
      });
      const result = await repo.submitFinalAttempt({
        finalId: detail.final.id,
        finalVersion: detail.final.version,
        clientAttemptId,
        requestHash,
        answers: input.answers,
      });
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: async (data) => {
      setReceipt(data);
      setPhase('result');
      setConfirmOpen(false);
      setMessage(null);
      await repo?.clearDraft?.(detail!.final.id, detail!.final.version);
      await queryClient.invalidateQueries({ queryKey: ['account', accountId, 'final-attempts'] });
      await queryClient.invalidateQueries({ queryKey: ['account', accountId, 'local'] });
    },
    onError: (error: { safeMessage?: string; retryable?: boolean }) => {
      setConfirmOpen(false);
      setMessage(error.safeMessage ?? 'Final gönderilemedi. Yeniden deneyin.');
      if (error.retryable) setRetryPending(true);
      else {
        setRetryPending(false);
        setClientAttemptId(createUiOperationId('final-submit'));
      }
    },
  });

  const resumeDraft = useCallback(() => {
    const draft = draftQuery.data;
    if (draft && draft.state !== 'VERIFIED' && Object.keys(draft.answers).length > 0) {
      setAnswers(draft.answers as Record<string, QuizAnswerPayload>);
      setCurrentIndex(0);
    } else {
      setAnswers({});
      setCurrentIndex(0);
    }
    setReceipt(null);
    setMessage(null);
    setRetryPending(false);
    setClientAttemptId(createUiOperationId('final-submit'));
    setPhase('taking');
  }, [draftQuery.data]);

  const persistDraftNow = useCallback(async () => {
    if (!repo || !finalId || !detail) return;
    const res = await repo.saveDraft?.({
      accountId: accountId ?? '',
      quizId: finalId,
      quizVersion: detail.final.version,
      clientAttemptId: createUiOperationId('final-draft'),
      state: 'DRAFT',
      answers,
      updatedAt: new Date().toISOString() as IsoUtcTimestamp,
    });
    if (res && !res.ok) setDraftBannerState('write_failed');
    else if (res && res.ok) setDraftBannerState(null);
  }, [accountId, answers, detail, finalId, repo]);

  useEffect(() => {
    if (!repo || !finalId || !detail || phase !== 'taking') return;
    const handle = setTimeout(() => {
      void persistDraftNow();
    }, 400);
    return () => clearTimeout(handle);
  }, [detail, finalId, persistDraftNow, phase, repo]);

  const questions = detail?.questions ?? [];
  const currentQuestion = questions[currentIndex] ?? null;
  const answeredCount = questions.filter((question) => isAnswered(question, answers[question.id])).length;
  const allAnswered = questions.length > 0 && answeredCount === questions.length;
  const progress = questions.length > 0 ? answeredCount / questions.length : 0;

  const openHistoryAttempt = useCallback(async (attemptId: string) => {
    if (!repo) return;
    setHistoryLoadingId(attemptId);
    setMessage(null);
    try {
      const result = await repo.readFinalReceipt(attemptId);
      if (result.ok && result.data) {
        setReceipt(result.data);
        setPhase('result');
      } else if (!result.ok) {
        setMessage(result.error.safeMessage);
      }
    } finally {
      if (mountedRef.current) setHistoryLoadingId(null);
    }
  }, [repo]);

  const isCompactPhone = metrics.width < 360;
  const footerBottomPad = Math.max(safeBottomInset, SPACING.md);
  const scrollBottomClearance = footerBottomPad + Math.max(44, getMinTouchTarget()) + SPACING.xxxl;

  if (!accountId) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="final-screen">
        <Screen maxWidth="quiz">
          <Header title="Final Değerlendirmesi" centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
          <ErrorState
            message="Final değerlendirmesini açmak için oturum açmanız gerekli."
            actionLabel="Giriş Yap"
            onAction={() => router.push('/(auth)/login')}
            testID="final-signin-state"
          />
        </Screen>
      </View>
    );
  }
  if (!repo) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="final-screen">
        <Screen maxWidth="quiz">
          <Header title="Final Değerlendirmesi" centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
          <ErrorState
            message="Bu ortamda final değerlendirmesi kullanılamıyor."
            actionLabel="Sınav Geçmişi"
            onAction={() => router.push('/quiz-history')}
            testID="final-unavailable-state"
          />
        </Screen>
      </View>
    );
  }
  if (showDetailSkeleton && !detail) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="final-screen">
        <Screen maxWidth="quiz">
          <Header title="Final Değerlendirmesi" centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
          <View style={styles.stack}>
            <Skeleton height={8} radius={RADIUS.xs} />
            <Skeleton height={28} width="64%" />
            <Skeleton height={148} radius={RADIUS.row} />
            {[0, 1, 2, 3].map((item) => <Skeleton key={item} height={54} radius={RADIUS.control} />)}
            <Skeleton height={48} radius={RADIUS.control} />
          </View>
        </Screen>
      </View>
    );
  }
  if ((detailQuery.error as { code?: string } | null | undefined)?.code === 'NOT_FOUND') {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="final-screen">
        <Screen maxWidth="quiz" testID="final-not-found">
          <Header title="Final Değerlendirmesi" centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
          <EmptyState
            title="Final bulunamadı"
            description="Bu kurs için yayınlanmış bir final değerlendirmesi yok."
            icon="clipboard-outline"
            actionLabel="Kursa Dön"
            onAction={() => safeBack(router, '/quiz-history')}
          />
        </Screen>
      </View>
    );
  }
  if (detailQuery.error) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="final-screen">
        <Screen maxWidth="quiz">
          <Header title="Final Değerlendirmesi" centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
          <ErrorState
            message={(detailQuery.error as { safeMessage?: string }).safeMessage ?? 'Final değerlendirmesi okunamadı.'}
            onRetry={() => void detailQuery.refetch()}
          />
        </Screen>
      </View>
    );
  }

  const header = (
    <Header
      title={phase === 'taking' ? 'Final Sınavı' : phase === 'result' ? 'Final Sonucu' : 'Final Değerlendirmesi'}
      centerTitle
      showBack
      onBack={() => {
        if (phase === 'taking') {
          setLeaveConfirmOpen(true);
          return;
        }
        if (phase !== 'start') {
          setPhase('start');
          setReceipt(null);
          return;
        }
        safeBack(router, '/quiz-history');
      }}
    />
  );

  if (!detail) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="final-screen">
        <Screen scroll maxWidth="quiz" safeBottomInset={safeBottomInset}>
          {header}
          <EmptyState
            title="Final değerlendirmesi yok"
            description="Bu kurs için henüz yayınlanmış bir final değerlendirmesi bulunmuyor."
          />
        </Screen>
      </View>
    );
  }

  if (phase === 'result' && receipt) {
    const outcomeSummary = summarizeReceiptOutcomes(receipt.outcomes);
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="final-screen">
        <Screen scroll maxWidth="quiz" safeBottomInset={safeBottomInset}>
          {header}
          <Card
            testID="final-result-card"
            elevated
            style={[
              styles.cardStack,
              { borderColor: receipt.passed ? colors.success : colors.warning },
            ]}
          >
            <View style={styles.badgeRow}>
              <Badge
                label={receipt.passed ? 'Geçtiniz' : 'Geçme notunun altında'}
                tone={receipt.passed ? 'success' : 'warning'}
                icon={receipt.passed ? 'checkmark-circle' : 'alert-circle'}
              />
              <Badge label={`%${receipt.percent}`} tone="accent" />
              <Badge label={`Geçme: %${receipt.passPercent}`} />
            </View>
            <Text variant="pageTitle">{detail.final.title}</Text>
            <View style={styles.answerSummary}>
              {outcomeSummary.correct !== null && outcomeSummary.incorrect !== null ? <><View style={styles.answerCount}>
                <Icon name="checkmark-circle-outline" size={18} tone="success" />
                <Text variant="label" tone="success" tabular>{outcomeSummary.correct} doğru</Text>
              </View>
              <View style={styles.answerCount}>
                <Icon name="close-circle-outline" size={18} tone="danger" />
                <Text variant="label" tone="danger" tabular>{outcomeSummary.incorrect} yanlış</Text>
              </View></> : <Text variant="bodySmall" tone="secondary">Soru ayrıntıları bu sonuç için mevcut değil.</Text>}
              <Text variant="caption" tone="secondary" tabular>
                {receipt.score} / {receipt.maxScore} puan
              </Text>
            </View>
            <Text variant="bodySmall" tone="secondary">
              Bu sonuç resmî final denemesidir; kurs tamamlanması ancak geçerli final ile sağlanır.
            </Text>
            <View style={styles.actionStack}>
              <Button
                label="Finali Tekrar Çöz"
                variant="primary"
                size="md"
                fullWidth
                onPress={() => {
                  setReceipt(null);
                  setAnswers({});
                  setCurrentIndex(0);
                  setPhase('start');
                }}
                testID="final-retake-btn"
              />
              {receipt.passed ? (
                <Button
                  label="Kurs Tamamlanma Özeti"
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={() => router.push(`/course/${courseId}/completed` as never)}
                  testID="final-open-completion"
                />
              ) : null}
            </View>
          </Card>

          {outcomeSummary.correct !== null ? <View style={styles.stack}>
            <Text variant="sectionTitle">Soru Özeti</Text>
            {detail.questions.map((question, index) => {
              const outcome = receipt.outcomes.find((entry) => entry.questionId === question.id);
              return (
                <Card key={question.id} testID={`final-outcome-${question.id}`} style={styles.cardStack}>
                  <View style={styles.badgeRow}>
                    <Badge label={`Soru ${index + 1}`} />
                    {outcome ? <><Badge
                      label={outcome?.correct ? 'Doğru' : 'Yanlış'}
                      tone={outcome?.correct ? 'success' : 'danger'}
                      icon={outcome?.correct ? 'checkmark' : 'close'}
                    />
                    <Badge label={`${outcome.pointsAwarded}/${outcome.maxPoints} puan`} /></> : <Badge label="Ayrıntı mevcut değil" />}
                  </View>
                  <Text variant="body">{question.prompt}</Text>
                  {outcome?.explanation ? (
                    <>
                      <Divider />
                      <Text variant="bodySmall" tone="secondary">{outcome.explanation}</Text>
                    </>
                  ) : null}
                </Card>
              );
            })}
          </View> : null}

          <Button
            label="Kursa Dön"
            variant="secondary"
            size="md"
            fullWidth
            onPress={() => safeBack(router, '/quiz-history')}
            testID="final-back-to-course"
          />
        </Screen>
      </View>
    );
  }

  if (phase === 'taking' && currentQuestion) {
    const answer = answers[currentQuestion.id];
    const answered = isAnswered(currentQuestion, answer);
    return (
      <SafeKeyboardContainer>
        <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="final-screen">
          <View style={styles.scrollRegion}>
            <Screen
              scroll
              maxWidth="quiz"
              edges={['top', 'left', 'right']}
              safeBottomInset={scrollBottomClearance}
            >
              {header}
              <Card testID="final-progress-card" style={styles.cardStack}>
                <View style={styles.rowBetween}>
                  <Text variant="label" tone="secondary" tabular>
                    Soru {currentIndex + 1} / {questions.length}
                  </Text>
                  <Text variant="label" tone="secondary" tabular>
                    {answeredCount} yanıtlandı
                  </Text>
                </View>
                <Progress value={Math.round(progress * 100)} label="Final ilerlemesi" />
                {message ? <Text variant="caption" tone="danger" accessibilityRole="alert">{message}</Text> : null}
              </Card>

              <Animated.View
                key={currentQuestion.id}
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
                <Card elevated testID={`final-question-${currentQuestion.id}`} style={styles.cardStack}>
                  <View style={styles.badgeRow}>
                    <Badge label={`${currentQuestion.points} puan`} tone="accent" />
                    {answered ? <Badge label="Yanıtlandı" tone="success" /> : <Badge label="Yanıt bekliyor" tone="warning" />}
                  </View>
                  <Text variant="sectionTitle" style={styles.questionPrompt}>{currentQuestion.prompt}</Text>
                  {renderDynamicQuestion(
                    currentQuestion,
                    answer,
                    (payload) => { if (!retryPending) setAnswers((previous) => ({ ...previous, [currentQuestion.id]: payload })); },
                    () => { if (!retryPending) setAnswers((previous) => {
                      const next = { ...previous };
                      delete next[currentQuestion.id];
                      return next;
                    }); },
                    submitMutation.isPending || retryPending,
                  )}
                </Card>
              </Animated.View>

              {draftBannerState ? (
                <DraftPersistenceBanner
                  state={draftBannerState}
                  onRetrySave={draftBannerState === 'write_failed' ? () => void persistDraftNow() : undefined}
                  testID="final-draft-persistence-banner"
                />
              ) : null}
              {!allAnswered ? (
                <Text variant="caption" tone="secondary">
                  Göndermek için tüm soruları yanıtlayın ({questions.length - answeredCount} kaldı).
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
            <View style={[styles.bottomBarInner, { maxWidth: metrics.quizMaxWidth }]}>
              <Button
                label="Önceki"
                variant="secondary"
                size="md"
                leadingIcon={isCompactPhone ? undefined : 'chevron-back'}
                disabled={currentIndex === 0 || submitMutation.isPending || retryPending}
                onPress={() => {
                  setQuestionDirection(-1);
                  setCurrentIndex((index) => Math.max(0, index - 1));
                }}
                testID="final-prev-btn"
              />
              {currentIndex < questions.length - 1 ? (
                <Button
                  label="Sonraki"
                  variant="primary"
                  size="md"
                  trailingIcon={isCompactPhone ? undefined : 'chevron-forward'}
                  disabled={!answered || submitMutation.isPending || retryPending}
                  onPress={() => {
                    setQuestionDirection(1);
                    setCurrentIndex((index) => Math.min(questions.length - 1, index + 1));
                  }}
                  testID="final-next-btn"
                  style={styles.flex1}
                />
              ) : (
                <Button
                  label={submitMutation.isPending ? 'Gönderiliyor…' : 'Finali Gönder'}
                  variant="primary"
                  size="md"
                  loading={submitMutation.isPending}
                  disabled={!allAnswered || submitMutation.isPending}
                  onPress={() => setConfirmOpen(true)}
                  testID="final-submit-btn"
                  style={styles.flex1}
                />
              )}
            </View>
          </View>

          <Dialog
            visible={confirmOpen}
            title="Finali gönder"
            message="Yanıtlarınız değerlendirilecek. Gönderdikten sonra bu deneme geçmişe kaydedilir."
            confirmLabel={submitMutation.isPending ? 'Gönderiliyor…' : 'Gönder'}
            cancelLabel="Vazgeç"
            confirmLoading={submitMutation.isPending}
            confirmDisabled={submitMutation.isPending}
            onConfirm={() => {
              if (!submitMutation.isPending) submitMutation.mutate({ answers });
            }}
            onCancel={() => {
              if (!submitMutation.isPending) setConfirmOpen(false);
            }}
            testID="final-submit-confirm-dialog"
          />
          <Dialog
            visible={leaveConfirmOpen}
            title="Finalden çık"
            message="Yanıtlarınız cihazda taslak olarak saklanır; sınav gönderilmez."
            confirmLabel="Taslağı Sakla ve Çık"
            cancelLabel="Sınava Dön"
            onConfirm={() => {
              void persistDraftNow();
              setLeaveConfirmOpen(false);
              setPhase('start');
              setReceipt(null);
            }}
            onCancel={() => setLeaveConfirmOpen(false)}
            testID="final-leave-confirm-dialog"
          />
        </View>
      </SafeKeyboardContainer>
    );
  }

  const previousAttempts = historyQuery.data ?? [];
  const draftAnswers = draftQuery.data && draftQuery.data.state !== 'VERIFIED'
    ? Object.keys(draftQuery.data.answers).length
    : 0;

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="final-screen">
      <Screen scroll maxWidth="quiz" safeBottomInset={safeBottomInset}>
        {header}
        <Card elevated testID="final-start-card" style={styles.heroCard}>
          <View style={styles.heroTitleBlock}>
            <Text variant="pageTitle">{detail.final.title}</Text>
            {detail.final.description ? (
              <Text variant="body" tone="secondary">{detail.final.description}</Text>
            ) : null}
          </View>

          <View style={styles.badgeRow}>
            <Badge label={`${detail.final.questionCount} soru`} icon="help-circle-outline" />
            <Badge label={`Geçme: %${detail.final.passPercent}`} tone="accent" icon="trophy-outline" />
            {detail.final.timeLimitSeconds ? (
              <Badge label={`Süre: ${Math.round(detail.final.timeLimitSeconds / 60)} dk`} icon="time-outline" />
            ) : null}
          </View>

          <View
            style={[
              styles.disclaimerBox,
              {
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.border.subtle,
              },
            ]}
          >
            <Icon name="information-circle-outline" size={18} tone="secondary" />
            <Text variant="caption" tone="secondary" style={styles.flex1}>
              Bu, modül quizlerinden ayrı bir kurs final değerlendirmesidir. Geçmek için en az %{detail.final.passPercent}
              {' '}puan gerekir; geçme koşulu tek başına bu değerlendirmeye uygulanır, modül quizleri ayrıca puanlanır.
            </Text>
          </View>

          {draftAnswers > 0 ? (
            <View
              style={[
                styles.disclaimerBox,
                {
                  backgroundColor: colors.warningSubtle,
                  borderColor: colors.warning,
                },
              ]}
            >
              <Icon name="time-outline" size={18} tone="warning" />
              <Text variant="caption" tone="warning" testID="final-draft-notice" style={styles.flex1}>
                Yarım kalan denemeniz var ({draftAnswers} yanıt). Devam edebilirsiniz.
              </Text>
            </View>
          ) : null}

          {message ? <Text variant="caption" tone="danger" accessibilityRole="alert">{message}</Text> : null}

          <View style={styles.heroCtaWrap}>
            <Button
              label={draftAnswers > 0 ? 'Devam Et' : 'Finale Başla'}
              variant="primary"
              size="lg"
              fullWidth
              leadingIcon="play-outline"
              onPress={resumeDraft}
              disabled={detail.final.questionCount === 0}
              testID="final-start-btn"
            />
          </View>
        </Card>

        <View style={styles.historySection}>
          <Text variant="sectionTitle">Geçmiş denemeler</Text>
          {showHistorySkeleton && !historyQuery.data ? <Skeleton height={88} radius={RADIUS.card} /> : null}
          {historyQuery.error ? (
            <ErrorState
              message={(historyQuery.error as { safeMessage?: string }).safeMessage ?? 'Final geçmişi okunamadı.'}
              onRetry={() => void historyQuery.refetch()}
            />
          ) : null}
          {!showHistorySkeleton && previousAttempts.length === 0 ? (
            <EmptyState
              title="Henüz final denemesi yok"
              description="İlk finalinizi başlattığınızda sonuçlar burada listelenir."
              icon="clipboard-outline"
            />
          ) : null}
          {previousAttempts.map((attempt) => (
            <Card key={attempt.attemptId} testID={`final-history-${attempt.attemptId}`} style={styles.attemptCard}>
              <View style={styles.attemptTopRow}>
                <Text variant="cardTitle" style={styles.flex1} numberOfLines={2}>
                  {attempt.finalTitle ?? attempt.title}
                </Text>
                <Badge
                  label={attempt.passed ? 'Geçti' : 'Kaldı'}
                  tone={attempt.passed ? 'success' : 'danger'}
                  icon={attempt.passed ? 'checkmark-circle' : 'close-circle'}
                />
              </View>
              <View style={[styles.attemptFooterRow, isCompactPhone && styles.attemptFooterCompact]}>
                <Text variant="caption" tone="secondary" tabular style={styles.flex1}>
                  {attempt.courseTitle ? `${attempt.courseTitle} · ` : ''}%{attempt.percent} · {new Date(attempt.submittedAt).toLocaleString(localeTag(getLanguage()))}
                </Text>
                <Button
                  label="Görüntüle"
                  variant="secondary"
                  size="sm"
                  trailingIcon="chevron-forward"
                  fullWidth={isCompactPhone}
                  loading={historyLoadingId === attempt.attemptId}
                  onPress={() => void openHistoryAttempt(attempt.attemptId)}
                  testID={`final-history-view-${attempt.attemptId}`}
                />
              </View>
            </Card>
          ))}
        </View>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollRegion: { flex: 1, minHeight: 0, overflow: 'hidden' },
  stack: { gap: SPACING.md },
  cardStack: { gap: SPACING.md },
  questionPrompt: { flexShrink: 1 },
  heroCard: { gap: SPACING.md },
  heroTitleBlock: { gap: SPACING.xs },
  disclaimerBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.hairline,
  },
  heroCtaWrap: {
    marginTop: SPACING.xs,
  },
  historySection: {
    gap: SPACING.md,
  },
  attemptCard: {
    gap: SPACING.md,
  },
  attemptTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  attemptFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  attemptFooterCompact: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: SPACING.sm,
  },
  actionStack: {
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  answerSummary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.md,
  },
  answerCount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs, alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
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
  flex1: { flex: 1, minWidth: 0 },
});
