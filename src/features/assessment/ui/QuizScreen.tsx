import React, { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInLeft, FadeInRight, FadeOutLeft, FadeOutRight } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type {
  CourseId,
  LessonId,
  PublicQuestionDto,
  QuizAnswerPayload,
  QuizId,
  UserId,
} from '@/contracts/models';
import type { AssessmentRepository } from '@/contracts/repositories';
import { validateQuestionAnswer } from '@/features/assessment/domain/questionValidator';
import { useQuiz, useQuizAttempt } from '@/features/assessment/hooks/useAssessment';
import { QuizResultScreen } from '@/features/assessment/ui/QuizResultScreen';
import {
  BooleanQuestion,
  FillBlankQuestion,
  ImageQuestion,
  MatchingQuestion,
  MultipleChoiceQuestion,
  OrderingQuestion,
  SingleChoiceQuestion,
} from '@/features/assessment/ui/questions';
import { getDefaultAssessmentRepo } from '@/features/learning/ui/learningUiHelpers';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Header,
  Progress,
  SafeKeyboardContainer,
  Screen,
  Skeleton,
  Text,
} from '@/design-system/primitives';
import { MOTION_DURATION, SPACING } from '@/design-system/tokens';
import { useMotionConfig } from '@/design-system/motion';
import { TR_STRINGS } from '@/localization';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';

export interface QuizScreenProps {
  quizId: QuizId;
  courseId?: CourseId;
  lessonId?: LessonId;
  nextLessonId?: LessonId;
  assessmentRepo?: AssessmentRepository;
  accountIdOverride?: UserId | null;
}

export function renderDynamicQuestion(
  question: PublicQuestionDto,
  answer: QuizAnswerPayload | undefined,
  onChange: (payload: QuizAnswerPayload) => void,
  onClear: () => void,
  disabled: boolean,
) {
  switch (question.type) {
    case 'single':
      return (
        <SingleChoiceQuestion
          question={question}
          value={answer?.type === 'single' ? answer : undefined}
          onChange={onChange}
          disabled={disabled}
        />
      );
    case 'multiple':
      return (
        <MultipleChoiceQuestion
          question={question}
          value={answer?.type === 'multiple' ? answer : undefined}
          onChange={onChange}
          disabled={disabled}
        />
      );
    case 'boolean':
      return (
        <BooleanQuestion
          question={question}
          value={answer?.type === 'boolean' ? answer : undefined}
          onChange={onChange}
          disabled={disabled}
        />
      );
    case 'fill':
      return (
        <FillBlankQuestion
          question={question}
          value={answer?.type === 'fill' ? answer : undefined}
          onChange={onChange}
          onClear={onClear}
          disabled={disabled}
        />
      );
    case 'ordering':
      return (
        <OrderingQuestion
          question={question}
          value={answer?.type === 'ordering' ? answer : undefined}
          onChange={onChange}
          disabled={disabled}
        />
      );
    case 'matching':
      return (
        <MatchingQuestion
          question={question}
          value={answer?.type === 'matching' ? answer : undefined}
          onChange={onChange}
          disabled={disabled}
        />
      );
    case 'image':
      return (
        <ImageQuestion
          question={question}
          value={answer?.type === 'image' ? answer : undefined}
          onChange={onChange}
          disabled={disabled}
        />
      );
  }
}

/**
 * Dynamic 7-question-type quiz runner built on `useQuiz` and `useQuizAttempt`.
 * Enforces durable draft persistence, double-tap submit lock, and zero client-side scoring.
 */
export function QuizScreen({
  quizId,
  courseId,
  lessonId,
  nextLessonId,
  assessmentRepo,
  accountIdOverride,
}: QuizScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { reduceMotion } = useMotionConfig();
  const { colors } = useTheme();
  const { session } = useAuthGate();
  const accountId =
    accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);

  const appServices = useOptionalAppServices();
  const resolvedRepo = useMemo(
    () => assessmentRepo ?? appServices?.assessment ?? getDefaultAssessmentRepo(),
    [assessmentRepo, appServices],
  );

  const queryClient = useQueryClient();
  const quizQuery = useQuiz(resolvedRepo, accountId, quizId);
  const quizDetail = quizQuery.data ?? null;
  // A verified receipt can complete the quiz lesson server-side; refresh the local learning reads
  // so the lesson screen and curriculum show the new completion state when the learner returns.
  const handleVerified = useCallback(() => {
    if (!accountId) return;
    void queryClient.invalidateQueries({ queryKey: ['account', accountId, 'local', 'progress'] });
    void queryClient.invalidateQueries({ queryKey: ['account', accountId, 'local', 'enrollments'] });
    void queryClient.invalidateQueries({ queryKey: ['account', accountId, 'local', 'curriculum'] });
  }, [accountId, queryClient]);
  const attemptOptions = useMemo(() => ({ onVerified: handleVerified }), [handleVerified]);
  const attempt = useQuizAttempt(resolvedRepo, accountId, quizDetail, attemptOptions);

  const [started, setStarted] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [questionDirection, setQuestionDirection] = useState<1 | -1>(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const localSubmitGuardRef = useRef(false);

  const snapshot = attempt.snapshot;

  const handleSubmit = useCallback(async () => {
    if (localSubmitGuardRef.current || isSubmitting) return;
    localSubmitGuardRef.current = true;
    setIsSubmitting(true);
    setValidationError(null);
    try {
      const res = await attempt.submit();
      if (res && !res.ok) {
        setValidationError(res.error.safeMessage);
      }
    } finally {
      localSubmitGuardRef.current = false;
      setIsSubmitting(false);
    }
  }, [attempt, isSubmitting]);

  const handleCheckStatus = useCallback(async () => {
    setIsCheckingStatus(true);
    try {
      await attempt.checkReceiptOnce();
    } finally {
      setIsCheckingStatus(false);
    }
  }, [attempt]);

  if (quizQuery.isLoading || attempt.isRestoring) {
    return (
      <Screen testID="quiz-loading-state">
        <Header title="Sınav Yükleniyor" showBack onBack={() => router.back()} />
        <View style={{ gap: 12 }}>
          <Skeleton height={8} radius={4} />
          <Skeleton height={28} width="68%" />
          <Skeleton height={148} radius={16} />
          {[0, 1, 2, 3].map((item) => <Skeleton key={item} height={54} radius={14} />)}
          <Skeleton height={48} radius={14} />
        </View>
      </Screen>
    );
  }

  if ((quizQuery.error as { code?: string } | null | undefined)?.code === 'NOT_FOUND') {
    return (
      <Screen testID="quiz-not-found-state">
        <Header title="Sınav" showBack onBack={() => router.back()} />
        <EmptyState
          title="Sınav bulunamadı"
          description="Bu sınav yayından kaldırılmış veya erişime kapalı olabilir."
          icon="help-circle-outline"
          actionLabel="Keşfet"
          onAction={() => router.push('/(tabs)/explore')}
        />
      </Screen>
    );
  }

  if (quizQuery.error || !quizDetail) {
    return (
      <Screen testID="quiz-error-state">
        <Header title="Sınav" showBack onBack={() => router.back()} />
        <ErrorState
          message={quizQuery.error?.safeMessage ?? TR_STRINGS.common.errorFallback}
          onRetry={() => void quizQuery.refetch()}
        />
      </Screen>
    );
  }

  if (quizDetail.questions.length === 0) {
    return (
      <Screen testID="quiz-empty-state">
        <Header title={quizDetail.quiz.title} showBack onBack={() => router.back()} />
        <EmptyState
          title="Bu sınavda henüz soru yok"
          description="Sınav soruları eklendiğinde buradan çözebilirsiniz."
          icon="help-circle-outline"
        />
      </Screen>
    );
  }

  // A fresh attempt opens on an explicit start card: learners see scope and pass mark
  // before the first answer, while a resumed draft with saved answers goes straight in.
  const hasSavedAnswers = Boolean(
    snapshot && Object.keys(snapshot.answers ?? {}).length > 0,
  );
  if (!started && !hasSavedAnswers) {
    return (
      <Screen scroll maxWidth="quiz" testID="quiz-intro">
        <Header title={quizDetail.quiz.title} showBack onBack={() => router.back()} />
        <Card elevated style={styles.introCard}>
          <Badge label={`${quizDetail.questions.length} soru`} tone="accent" icon="help-circle-outline" />
          <Text variant="body" tone="secondary">
            Sınavı istediğiniz zaman başlatabilirsiniz. Cevaplarınız otomatik olarak kaydedilir;
            göndermeden önce sorular arasında geçiş yapabilirsiniz.
          </Text>
          <View style={styles.introStats}>
            <View style={styles.introStat}>
              <Text variant="caption" tone="secondary">Soru</Text>
              <Text variant="cardTitle">{quizDetail.questions.length}</Text>
            </View>
            <View style={styles.introStat}>
              <Text variant="caption" tone="secondary">Geçme notu</Text>
              <Text variant="cardTitle">%{quizDetail.quiz.passPercent}</Text>
            </View>
            <View style={styles.introStat}>
              <Text variant="caption" tone="secondary">Toplam puan</Text>
              <Text variant="cardTitle">
                {quizDetail.questions.reduce((sum, question) => sum + question.points, 0)}
              </Text>
            </View>
          </View>
        </Card>
        <Button
          label="Sınava Başla"
          size="lg"
          fullWidth
          leadingIcon="play-outline"
          onPress={() => setStarted(true)}
          testID="quiz-start-btn"
        />
      </Screen>
    );
  }

  if (
    snapshot &&
    (snapshot.state === 'VERIFIED' ||
      snapshot.state === 'PENDING_REMOTE' ||
      snapshot.state === 'ERROR' ||
      snapshot.state === 'REJECTED')
  ) {
    return (
      <QuizResultScreen
        quizId={quizDetail.quiz.id}
        state={snapshot.state}
        clientAttemptId={snapshot.clientAttemptId}
        receipt={snapshot.receipt}
        errorMessage={snapshot.lastError?.safeMessage ?? null}
        quizTitle={quizDetail.quiz.title}
        courseId={courseId ?? quizDetail.quiz.courseId}
        lessonId={lessonId ?? quizDetail.quiz.lessonId ?? undefined}
        nextLessonId={nextLessonId}
        assessmentRepo={resolvedRepo}
        accountIdOverride={accountId}
        isCheckingStatus={isCheckingStatus}
        isRetrying={isSubmitting}
        onCheckStatus={() => void handleCheckStatus()}
        onRetry={() => void handleSubmit()}
        onRetake={() => {
          setCurrentIndex(0);
          void attempt.resetForNewAttempt();
        }}
        onPracticeWrong={snapshot.receipt && snapshot.receipt.outcomes.some((outcome) => !outcome.correct)
          ? () => router.push({
            pathname: '/quiz/[id]/practice',
            params: { id: quizDetail.quiz.id, attemptId: snapshot.clientAttemptId },
          } as never)
          : undefined}
      />
    );
  }

  const questions = quizDetail.questions;
  const safeIndex = Math.min(currentIndex, questions.length - 1);
  const currentQuestion = questions[safeIndex]!;
  const currentAnswer = snapshot?.answers[currentQuestion.id];
  const currentValidation = validateQuestionAnswer(currentQuestion, currentAnswer);

  const isLocked =
    !snapshot ||
    snapshot.lockedSubmission !== null ||
    snapshot.state === 'SUBMITTING' ||
    isSubmitting;
  const isReady = snapshot?.state === 'READY';
  const progressPercent = ((safeIndex + 1) / questions.length) * 100;

  return (
    <SafeKeyboardContainer>
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-screen">
        <Screen
          scroll
          maxWidth="quiz"
          edges={['top', 'left', 'right']}
          safeBottomInset={insets.bottom + 84}
        >
          <Header
            title="Sınav"
            subtitle={quizDetail.quiz.title.split(':')[0]?.trim() || quizDetail.quiz.title}
            showBack
            onBack={() => router.back()}
            rightSlot={
              <Badge
                label={isReady ? 'Gönderime hazır' : 'Taslak kaydedildi'}
                tone={isReady ? 'success' : 'neutral'}
                icon={isReady ? 'checkmark-circle-outline' : 'save-outline'}
              />
            }
          />

          <Progress
            value={progressPercent}
            label={`Soru ${safeIndex + 1} / ${questions.length}`}
            testID="quiz-progress-bar"
          />

          <Animated.View
            key={currentQuestion.id}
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
            <Card elevated testID={`quiz-question-card-${currentQuestion.id}`}>
              <Text variant="sectionTitle">{currentQuestion.prompt}</Text>
            </Card>

            {renderDynamicQuestion(
              currentQuestion,
              currentAnswer,
              (payload) => {
                setValidationError(null);
                void attempt.setAnswer(currentQuestion.id, payload);
              },
              () => {
                setValidationError(null);
                void attempt.clearAnswer(currentQuestion.id);
              },
              isLocked,
            )}

            {validationError ? (
              <Text variant="caption" tone="danger" accessibilityRole="alert" testID="quiz-validation-error">
                {validationError}
              </Text>
            ) : !currentValidation.ok && currentAnswer !== undefined ? (
              <Text variant="caption" tone="warning" testID="quiz-inline-hint">
                {currentValidation.error.safeMessage}
              </Text>
            ) : null}
          </Animated.View>
        </Screen>

        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: colors.surfaceElevated,
              borderTopColor: colors.border.subtle,
              paddingBottom: Math.max(insets.bottom, SPACING.md),
            },
          ]}
        >
          <Button
            testID="quiz-prev-btn"
            label="Önceki"
            variant="secondary"
            size="md"
            disabled={safeIndex === 0 || isSubmitting}
            onPress={() => {
              setQuestionDirection(-1);
              setCurrentIndex((i) => Math.max(0, i - 1));
            }}
          />

          {safeIndex < questions.length - 1 ? (
            <Button
              testID="quiz-next-btn"
              label="Sonraki"
              size="md"
              onPress={() => {
                setQuestionDirection(1);
                setCurrentIndex((i) => Math.min(questions.length - 1, i + 1));
              }}
              style={styles.flex1}
            />
          ) : null}

          <Button
            testID="quiz-submit-btn"
            label="Gönder"
            variant={safeIndex === questions.length - 1 || isReady ? 'primary' : 'secondary'}
            size="md"
            loading={isSubmitting}
            disabled={!isReady || isSubmitting}
            onPress={() => void handleSubmit()}
            style={safeIndex === questions.length - 1 ? styles.flex1 : undefined}
          />
        </View>
      </View>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  questionBlock: {
    gap: SPACING.md,
  },
  questionHeader: {
    marginBottom: SPACING.sm,
  },
  introCard: {
    gap: SPACING.md,
  },
  introStats: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  introStat: {
    flex: 1,
    gap: SPACING.xs,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
  },
  flex1: {
    flex: 1,
  },
});
