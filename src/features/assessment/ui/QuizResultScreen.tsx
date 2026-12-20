import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type {
  ClientAttemptId,
  CourseId,
  LessonId,
  QuizAttemptState,
  QuizId,
  UserId,
  VerifiedQuizReceipt,
} from '@/contracts/models';
import type { AssessmentRepository } from '@/contracts/repositories';
import { getDefaultAssessmentRepo } from '@/features/learning/ui/learningUiHelpers';
import {
  Badge,
  Button,
  Card,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  Screen,
  Skeleton,
  Text,
} from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { TR_STRINGS } from '@/localization';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useTheme } from '@/providers/ThemeProvider';
import { summarizeReceiptOutcomes } from '@/features/assessment/domain/receiptPresentation';

export interface QuizResultScreenProps {
  quizId: QuizId;
  state?: Extract<QuizAttemptState, 'VERIFIED' | 'PENDING_REMOTE' | 'ERROR' | 'REJECTED'>;
  clientAttemptId?: ClientAttemptId;
  receipt?: VerifiedQuizReceipt | null;
  errorMessage?: string | null;
  quizTitle?: string;
  courseId?: CourseId;
  lessonId?: LessonId;
  nextLessonId?: LessonId;
  assessmentRepo?: AssessmentRepository;
  accountIdOverride?: UserId | null;
  isCheckingStatus?: boolean;
  isRetrying?: boolean;
  onCheckStatus?: () => void;
  onRetry?: () => void;
  onRetake?: () => void;
  /** Opens an isolated wrong-answer practice attempt; original receipt is untouched. */
  onPracticeWrong?: () => void;
  onBackToLesson?: () => void;
  onNextLesson?: () => void;
}

/**
 * Displays server-verified quiz results vs honest `PENDING_REMOTE` / `ERROR` / `REJECTED` states.
 * Zero fake confetti or unverified XP on pending or failed outcomes.
 */
export function QuizResultScreen({
  quizId,
  state,
  clientAttemptId,
  receipt = null,
  errorMessage = null,
  quizTitle = 'Sınav Sonucu',
  courseId,
  lessonId,
  nextLessonId,
  assessmentRepo,
  isCheckingStatus = false,
  isRetrying = false,
  onCheckStatus,
  onRetry,
  onRetake,
  onPracticeWrong,
  onBackToLesson,
  onNextLesson,
}: QuizResultScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();

  const appServices = useOptionalAppServices();
  const resolvedRepo = useMemo(
    () => assessmentRepo ?? appServices?.assessment ?? getDefaultAssessmentRepo(),
    [assessmentRepo, appServices],
  );

  const [fetchedReceipt, setFetchedReceipt] = useState<VerifiedQuizReceipt | null>(null);
  const [standaloneChecking, setStandaloneChecking] = useState(false);
  const [standaloneError, setStandaloneError] = useState<string | null>(null);
  const [standaloneLoading, setStandaloneLoading] = useState(
    Boolean(!state && clientAttemptId && canAccessPersonalData && accountId),
  );

  const checkStandaloneReceipt = async () => {
    if (!clientAttemptId || !canAccessPersonalData || !accountId) return;
    setStandaloneChecking(true);
    const res = await resolvedRepo.readReceipt(clientAttemptId);
    setStandaloneChecking(false);
    setStandaloneLoading(false);
    if (res.ok) {
      if (res.data) {
        setFetchedReceipt(res.data);
        setStandaloneError(null);
      }
    } else {
      setStandaloneError(res.error.safeMessage);
    }
  };

  useEffect(() => {
    if (state || !clientAttemptId || !canAccessPersonalData || !accountId) {
      return;
    }
    let active = true;
    void resolvedRepo.readReceipt(clientAttemptId).then((res) => {
      if (!active) return;
      setStandaloneLoading(false);
      if (res.ok && res.data) {
        setFetchedReceipt(res.data);
      } else if (!res.ok) {
        setStandaloneError(res.error.safeMessage);
      }
    });
    return () => {
      active = false;
    };
  }, [clientAttemptId, resolvedRepo, state, canAccessPersonalData, accountId]);

  const effectiveReceipt = receipt ?? fetchedReceipt;
  const outcomeSummary = summarizeReceiptOutcomes(effectiveReceipt?.outcomes ?? []);
  const effectiveError = errorMessage ?? standaloneError;
  const effectiveState: Extract<QuizAttemptState, 'VERIFIED' | 'PENDING_REMOTE' | 'ERROR' | 'REJECTED'> =
    state ?? (effectiveReceipt ? 'VERIFIED' : effectiveError ? 'ERROR' : 'PENDING_REMOTE');

  const handleRetake = () => {
    if (onRetake) {
      onRetake();
      return;
    }
    router.replace({ pathname: '/quiz/[id]', params: { id: quizId } });
  };

  const handleBackToLesson = () => {
    if (onBackToLesson) {
      onBackToLesson();
      return;
    }
    if (lessonId && courseId) {
      router.replace({ pathname: '/lesson/[id]', params: { id: lessonId, courseId } });
      return;
    }
    safeBack(router, '/quiz-history');
  };

  const handleNextLesson = () => {
    if (onNextLesson) {
      onNextLesson();
      return;
    }
    if (nextLessonId && courseId) {
      router.replace({ pathname: '/lesson/[id]', params: { id: nextLessonId, courseId } });
    }
  };

  if (standaloneLoading) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-result-screen">
        <Screen maxWidth="quiz" testID="quiz-result-loading">
          <Header title={quizTitle} centerTitle showBack onBack={() => safeBack(router, '/quiz-history')} />
          <View style={styles.stack}>
            <Skeleton height={168} radius={RADIUS.row} />
            <View style={styles.skeletonRow}>
              <Skeleton height={64} width="31%" radius={RADIUS.md} />
              <Skeleton height={64} width="31%" radius={RADIUS.md} />
              <Skeleton height={64} width="31%" radius={RADIUS.md} />
            </View>
            <Skeleton height={52} radius={RADIUS.control} />
            <Skeleton height={44} radius={RADIUS.control} />
          </View>
        </Screen>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="quiz-result-screen">
      <Screen scroll maxWidth="quiz" safeBottomInset={insets.bottom}>
        <Header title={quizTitle} centerTitle showBack onBack={handleBackToLesson} />

      {effectiveState === 'VERIFIED' && effectiveReceipt ? (
        <View testID="quiz-result-verified" style={styles.stack}>
          <Card
            elevated
            style={{
              borderColor: effectiveReceipt.passed ? colors.success : colors.warning,
            }}
          >
            {effectiveReceipt.passed ? (
              <Badge
                label="Başarıyla Geçtiniz"
                tone="success"
                icon="checkmark-circle"
              />
            ) : (
              <Badge
                label="Geçme Sınırının Altında"
                tone="warning"
                icon="refresh-circle-outline"
              />
            )}

            <View style={styles.scoreRow}>
              <View style={styles.flex1}>
                <Text variant="display" tabular>
                  %{Math.round(effectiveReceipt.percent)}
                </Text>
                <Text variant="body" tone="secondary" tabular>
                  Geçme notu: %{effectiveReceipt.passPercent}
                </Text>
              </View>

            </View>
            {outcomeSummary.correct !== null && outcomeSummary.incorrect !== null ? <View style={styles.answerSummary}>
              <View testID="quiz-correct-count" style={styles.answerCount}>
                <Icon name="checkmark-circle-outline" size={18} tone="success" />
                <Text variant="label" tone="success">
                  {outcomeSummary.correct} doğru
                </Text>
              </View>
              <View testID="quiz-incorrect-count" style={styles.answerCount}>
                <Icon name="close-circle-outline" size={18} tone="danger" />
                <Text variant="label" tone="danger">
                  {outcomeSummary.incorrect} yanlış
                </Text>
              </View>
            </View> : <Text variant="bodySmall" tone="secondary">Soru ayrıntıları bu sonuç için mevcut değil.</Text>}
          </Card>

          {outcomeSummary.correct !== null ? (
            <View style={styles.stack}>
              <Text variant="sectionTitle">Soru Özeti</Text>
              {effectiveReceipt.outcomes.map((outcome, idx) => (
                <Card key={outcome.questionId} testID={`result-outcome-${outcome.questionId}`}>
                  <View style={styles.outcomeHeader}>
                    <Text variant="label">Soru {idx + 1}</Text>
                    <Badge
                      label={outcome.correct ? 'Doğru' : 'Yanlış'}
                      tone={outcome.correct ? 'success' : 'danger'}
                      icon={outcome.correct ? 'checkmark' : 'close'}
                    />
                  </View>
                  
                  {outcome.explanation ? (
                    <>
                      <Divider />
                      <Text variant="body">{outcome.explanation}</Text>
                    </>
                  ) : null}
                </Card>
              ))}
            </View>
          ) : null}

          <View style={styles.actions}>
            {onPracticeWrong && outcomeSummary.canPracticeWrong ? (
              <Button
                testID="quiz-practice-wrong-btn"
                label="Yanlışları Tekrar Çöz"
                variant="primary"
                onPress={onPracticeWrong}
              />
            ) : null}
            <Button
              testID="quiz-retake-btn"
              label="Tekrar Çöz"
              variant="secondary"
              onPress={handleRetake}
            />
            {nextLessonId ? (
              <Button
                testID="quiz-next-lesson-btn"
                label="Sonraki Derse Geç"
                onPress={handleNextLesson}
              />
            ) : (
              <Button
                testID="quiz-back-lesson-btn"
                label="Derse Dön"
                onPress={handleBackToLesson}
              />
            )}
          </View>
        </View>
      ) : null}

      {!clientAttemptId && !effectiveReceipt ? (
        <Card testID="quiz-result-unavailable">
          <EmptyState
            title="Sonuç bulunamadı"
            description="Bu bağlantıda doğrulanmış bir sınav sonucu yok. Sınav geçmişinizden bir deneme seçin."
            icon="document-text-outline"
            actionLabel="Sınav Geçmişi"
            onAction={() => router.push('/quiz-history')}
          />
        </Card>
      ) : effectiveState === 'PENDING_REMOTE' ? (
        <Card testID="quiz-result-pending" style={{ borderColor: colors.warning }}>
          <Badge
            label={TR_STRINGS.common.syncPending}
            tone="warning"
            icon="time-outline"
          />
          <Text variant="sectionTitle">{TR_STRINGS.common.syncPending}</Text>
          <Text variant="body" tone="secondary">
            Yanıtlarınız cihazda güvenle kilitlendi. Sunucu doğrulaması tamamlandığında kesin sonuç burada gösterilecektir.
          </Text>
          {clientAttemptId ? (
            <Text variant="caption" tone="muted">
              Deneme Kimliği: {clientAttemptId}
            </Text>
          ) : null}
          <Button
            testID="quiz-check-status-btn"
            label="Durumu Kontrol Et"
            variant="primary"
            loading={isCheckingStatus || standaloneChecking}
            onPress={() => {
              if (onCheckStatus) {
                onCheckStatus();
              } else {
                void checkStandaloneReceipt();
              }
            }}
          />
          <Button
            label="Derse Dön"
            variant="secondary"
            onPress={handleBackToLesson}
          />
        </Card>
      ) : null}

      {effectiveState === 'ERROR' ? (
        <View testID="quiz-result-error" style={styles.stack}>
          <ErrorState
            title="Gönderim Tamamlanamadı"
            message={
              effectiveError ??
              'Sunucuya ulaşılırken bir hata oluştu. Yanıtlarınız korundu, aynı deneme kimliğiyle tekrar deneyebilirsiniz.'
            }
          />
          {clientAttemptId ? (
            <Text variant="caption" tone="muted" align="center">
              Korunan Deneme Kimliği: {clientAttemptId}
            </Text>
          ) : null}
          <Button
            testID="quiz-retry-btn"
            label={TR_STRINGS.common.retry}
            loading={isRetrying}
            onPress={onRetry ?? (() => void checkStandaloneReceipt())}
          />
          <Button label="Derse Dön" variant="secondary" onPress={handleBackToLesson} />
        </View>
      ) : null}

      {effectiveState === 'REJECTED' ? (
        <View testID="quiz-result-rejected" style={styles.stack}>
          <ErrorState
            title="Deneme Geçersiz Sayıldı"
            message={
              effectiveError ??
              'Bu sınav denemesi sunucu politikası veya sürüm değişikliği nedeniyle kabul edilmedi.'
            }
          />
          <Button
            testID="quiz-new-attempt-btn"
            label="Yeni Deneme Başlat"
            onPress={
              onRetake ??
              (() => router.replace({ pathname: '/quiz/[id]', params: { id: quizId } }))
            }
          />
        </View>
      ) : null}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  skeletonRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  stack: {
    gap: SPACING.md,
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    marginTop: SPACING.md,
  },
  flex1: {
    flex: 1,
    gap: SPACING.xs,
  },
  answerSummary: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.md,
    marginTop: SPACING.md,
  },
  answerCount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  outcomeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.xs,
  },
  actions: {
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
});
