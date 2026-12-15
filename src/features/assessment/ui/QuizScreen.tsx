import React, { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInLeft, FadeInRight, FadeOutLeft, FadeOutRight } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { DraftPersistenceBanner } from '@/features/offline/ui/DraftPersistenceBanner';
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
import { BORDER_WIDTH, MOTION_DURATION, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useMotionConfig } from '@/design-system/motion';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { TR_STRINGS } from '@/localization';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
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
  const metrics = useWindowSizeClass();
  const { reduceMotion } = useMotionConfig();
  const { colors } = useTheme();
  const { accountId } = usePersonalAccountScope(accountIdOverride);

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

  const showQuizSkeleton = useDelayedLoading(quizQuery.isLoading);

  const handleCheckStatus = useCallback(async () => {
    setIsCheckingStatus(true);
    try {
      await attempt.checkReceiptOnce();
    } finally {
      setIsCheckingStatus(false);
    }
  }, [attempt]);

  if ((showQuizSkeleton && !quizQuery.data) || attempt.isRestoring) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-screen">
        <Screen maxWidth="quiz" testID="quiz-loading-state">
          <Header title="Sınav Yükleniyor" centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
          <View style={styles.skeletonStack}>
            <Skeleton height={8} radius={RADIUS.xs} />
            <Skeleton height={28} width="68%" />
            <Skeleton height={148} radius={RADIUS.row} />
            {[0, 1, 2, 3].map((item) => <Skeleton key={item} height={54} radius={RADIUS.control} />)}
            <Skeleton height={48} radius={RADIUS.control} />
          </View>
        </Screen>
      </View>
    );
  }

  if ((quizQuery.error as { code?: string } | null | undefined)?.code === 'NOT_FOUND') {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-screen">
        <Screen maxWidth="quiz" testID="quiz-not-found-state">
          <Header title="Sınav" centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
          <EmptyState
            title="Sınav bulunamadı"
            description="Bu sınav yayından kaldırılmış veya erişime kapalı olabilir."
            icon="help-circle-outline"
            actionLabel="Keşfet"
            onAction={() => router.push('/(tabs)/explore')}
          />
        </Screen>
      </View>
    );
  }

  if (quizQuery.error || !quizDetail) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-screen">
        <Screen maxWidth="quiz" testID="quiz-error-state">
          <Header title="Sınav" centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
          <ErrorState
            message={quizQuery.error?.safeMessage ?? TR_STRINGS.common.errorFallback}
            onRetry={() => void quizQuery.refetch()}
          />
        </Screen>
      </View>
    );
  }

  if (quizDetail.questions.length === 0) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-screen">
        <Screen maxWidth="quiz" testID="quiz-empty-state">
          <Header title={quizDetail.quiz.title} centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
          <EmptyState
            title="Bu sınavda henüz soru yok"
            description="Sınav soruları eklendiğinde buradan çözebilirsiniz."
            icon="help-circle-outline"
          />
        </Screen>
      </View>
    );
  }

  // A fresh attempt opens on an explicit start card: learners see scope and pass mark
  // before the first answer, while a resumed draft with saved answers goes straight in.
  const hasSavedAnswers = Boolean(
    snapshot && Object.keys(snapshot.answers ?? {}).length > 0,
  );
  if (!started && !hasSavedAnswers) {
    const totalPoints = quizDetail.questions.reduce((sum, question) => sum + question.points, 0);
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-screen">
        <Screen scroll maxWidth="quiz" safeBottomInset={insets.bottom} testID="quiz-intro">
          <Header title={quizDetail.quiz.title} centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
          <Card elevated style={styles.introCard}>
            <View style={styles.introBadgeRow}>
              <Badge label={`${quizDetail.questions.length} soru`} tone="accent" icon="help-circle-outline" />
              <Badge label={`Geçme: %${quizDetail.quiz.passPercent}`} icon="trophy-outline" />
            </View>
            <Text variant="pageTitle">{quizDetail.quiz.title}</Text>
            <Text variant="body" tone="secondary">
              Sınavı istediğiniz zaman başlatabilirsiniz. Cevaplarınız otomatik olarak kaydedilir;
              göndermeden önce sorular arasında geçiş yapabilirsiniz.
            </Text>
            <View style={styles.introStats}>
              <View style={[styles.introStat, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
                <Text variant="caption" tone="secondary">Soru</Text>
                <Text variant="cardTitle" tabular>{quizDetail.questions.length}</Text>
              </View>
              <View style={[styles.introStat, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
                <Text variant="caption" tone="secondary">Geçme notu</Text>
                <Text variant="cardTitle" tabular>%{quizDetail.quiz.passPercent}</Text>
              </View>
              <View style={[styles.introStat, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
                <Text variant="caption" tone="secondary">Toplam puan</Text>
                <Text variant="cardTitle" tabular>{totalPoints}</Text>
              </View>
            </View>
            <View style={styles.introCtaWrap}>
              <Button
                label="Sınava Başla"
                size="lg"
                fullWidth
                leadingIcon="play-outline"
                onPress={() => setStarted(true)}
                testID="quiz-start-btn"
              />
            </View>
          </Card>
        </Screen>
      </View>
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
  const isCompactPhone = metrics.width < 360;
  const footerBottomPad = Math.max(insets.bottom, SPACING.md);
  const scrollBottomClearance = footerBottomPad + Math.max(44, getMinTouchTarget()) + SPACING.xxxl;
  const goToPreviousQuestion = () => {
    setQuestionDirection(-1);
    setCurrentIndex((i) => Math.max(0, i - 1));
  };
  const goToNextQuestion = () => {
    setQuestionDirection(1);
    setCurrentIndex((i) => Math.min(questions.length - 1, i + 1));
  };
  const previousButton = (
    <Button testID="quiz-prev-btn" label="Önceki" variant="secondary" size="md"
      leadingIcon={isCompactPhone ? undefined : 'chevron-back'}
      disabled={safeIndex === 0 || isSubmitting} onPress={goToPreviousQuestion}
      style={isCompactPhone ? styles.flex1 : undefined} />
  );
  const nextButton = safeIndex < questions.length - 1 ? (
    <Button testID="quiz-next-btn" label="Sonraki" size="md"
      trailingIcon={isCompactPhone ? undefined : 'chevron-forward'} disabled={isSubmitting}
      onPress={goToNextQuestion} style={styles.flex1} />
  ) : null;
  const submitButton = (
    <Button testID="quiz-submit-btn" label="Gönder"
      variant={safeIndex === questions.length - 1 || isReady ? 'primary' : 'secondary'} size="md"
      fullWidth={isCompactPhone} loading={isSubmitting} disabled={!isReady || isSubmitting}
      onPress={() => void handleSubmit()} style={!isCompactPhone && safeIndex === questions.length - 1 ? styles.flex1 : undefined} />
  );

  return (
    <SafeKeyboardContainer>
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-screen">
        <View style={styles.scrollRegion}>
        <Screen
          scroll
          maxWidth="quiz"
          edges={['top', 'left', 'right']}
          safeBottomInset={scrollBottomClearance}
        >
          <Header
            title="Sınav"
            subtitle={quizDetail.quiz.title.split(':')[0]?.trim() || quizDetail.quiz.title}
            showBack
            onBack={() => safeBack(router, '/quiz-history')}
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
            <Card elevated testID={`quiz-question-card-${currentQuestion.id}`} style={styles.questionCard}>
              <View style={styles.introBadgeRow}>
                <Badge label={`Soru ${safeIndex + 1}`} tone="neutral" />
                <Badge label={`${currentQuestion.points} puan`} tone="accent" />
              </View>
              <Text variant="sectionTitle" style={styles.questionPrompt}>{currentQuestion.prompt}</Text>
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

            {attempt.draftBannerState ? (
              <DraftPersistenceBanner
                state={attempt.draftBannerState}
                onRetrySave={attempt.draftBannerState === 'write_failed' ? () => void attempt.retryDraftSave() : undefined}
                testID="quiz-draft-persistence-banner"
              />
            ) : null}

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
          <View style={[styles.bottomBarInner, { maxWidth: metrics.quizMaxWidth }, isCompactPhone && styles.compactBottomBarInner]}>
            {isCompactPhone ? (
              <>
                <View style={styles.compactNavigationRow} testID="quiz-compact-navigation">
                  {previousButton}
                  {nextButton ?? <View style={styles.flex1} />}
                </View>
                {submitButton}
              </>
            ) : <>
              {previousButton}
              {nextButton}
              {submitButton}
            </>}
          </View>
        </View>
      </View>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollRegion: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
  },
  skeletonStack: {
    gap: SPACING.md,
  },
  questionBlock: {
    gap: SPACING.md,
  },
  questionCard: {
    gap: SPACING.sm,
  },
  questionPrompt: {
    flexShrink: 1,
  },
  introCard: {
    gap: SPACING.md,
  },
  introBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    alignItems: 'center',
  },
  introStats: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  introStat: {
    flex: 1,
    minWidth: 0,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.hairline,
    gap: SPACING.xs,
  },
  introCtaWrap: {
    marginTop: SPACING.xs,
  },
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
  compactBottomBarInner: {
    flexDirection: 'column',
  },
  compactNavigationRow: {
    width: '100%',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  flex1: {
    flex: 1,
    minWidth: 0,
  },
});
