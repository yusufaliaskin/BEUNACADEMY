import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { getLanguage, localeTag } from '@/localization/languageStore';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
import { computeQuizRequestHash } from '@/features/assessment/domain/canonicalHash';
import { renderDynamicQuestion } from '@/features/assessment/ui/QuizScreen';
import { createUiOperationId } from '@/features/discovery/ui/catalogUiHelpers';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Header,
  Progress,
  Screen,
  Skeleton,
  Text,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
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
  const queryClient = useQueryClient();
  const services = useOptionalAppServices();
  const { session } = useAuthGate();
  const accountId: UserId | null = session?.user.id ?? null;
  const repo = finalPort ?? finalRepoOf(services, courseId, accountId);

  const [phase, setPhase] = useState<Phase>('start');
  const [answers, setAnswers] = useState<Record<string, QuizAnswerPayload>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [receipt, setReceipt] = useState<FinalAttemptReceiptDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [historyLoadingId, setHistoryLoadingId] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => () => { mountedRef.current = false; }, []);

  const detailQuery = useQuery({
    queryKey: ['account', accountId, 'final', courseId],
    enabled: Boolean(accountId && repo && courseId),
    queryFn: async () => {
      const result = await repo!.getCourseFinal(courseId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const historyQuery = useQuery({
    queryKey: ['account', accountId, 'final-attempts'],
    enabled: Boolean(accountId && repo),
    queryFn: async () => {
      const result = await repo!.listMyFinalAttempts();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const detail: FinalAssessmentDetailDto | null = detailQuery.data ?? null;
  const finalId = detail?.final.id ?? null;
  const draftQuery = useQuery({
    queryKey: ['account', accountId, 'final-draft', finalId, detail?.final.version ?? 0],
    enabled: Boolean(accountId && repo && finalId && detail),
    queryFn: async () => {
      if (!repo || !finalId || !detail) return null;
      const result = await repo.loadDraft?.(finalId, detail.final.version);
      return result && result.ok ? result.data : null;
    },
  });

  const submitMutation = useMutation({
    mutationFn: async (input: { answers: Record<string, QuizAnswerPayload> }) => {
      if (!repo || !detail) throw new Error('Final değerlendirmesi açılamadı.');
      const operationId = createUiOperationId('final-submit');
      const requestHash = computeQuizRequestHash({
        quizId: detail.final.id,
        quizVersion: detail.final.version,
        answers: input.answers,
      });
      const result = await repo.submitFinalAttempt({
        finalId: detail.final.id,
        finalVersion: detail.final.version,
        clientAttemptId: operationId,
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
    onError: (error: { safeMessage?: string }) => {
      setConfirmOpen(false);
      setMessage(error.safeMessage ?? 'Final gönderilemedi. Yeniden deneyin.');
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
    setPhase('taking');
  }, [draftQuery.data]);

  useEffect(() => {
    if (!repo || !finalId || !detail || phase !== 'taking') return;
    const handle = setTimeout(() => {
      void repo.saveDraft?.({
        accountId: accountId ?? '',
        quizId: finalId,
        quizVersion: detail.final.version,
        clientAttemptId: createUiOperationId('final-draft'),
        state: 'DRAFT',
        answers,
        updatedAt: new Date().toISOString() as IsoUtcTimestamp,
      });
    }, 400);
    return () => clearTimeout(handle);
  }, [accountId, answers, detail, finalId, phase, repo]);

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

  if (!accountId) {
    return (
      <Screen>
        <Header title="Final Değerlendirmesi" showBack onBack={() => router.back()} />
        <ErrorState message="Final değerlendirmesini açmak için öğrenci oturumu gerekli." />
      </Screen>
    );
  }
  if (!repo) {
    return (
      <Screen>
        <Header title="Final Değerlendirmesi" showBack onBack={() => router.back()} />
        <ErrorState message="Bu ortamda final değerlendirmesi kullanılamıyor." />
      </Screen>
    );
  }
  if (detailQuery.isLoading) {
    return (
      <Screen>
        <Header title="Final Değerlendirmesi" showBack onBack={() => router.back()} />
        <View style={{ gap: 12 }}>
          <Skeleton height={8} radius={4} />
          <Skeleton height={28} width="64%" />
          <Skeleton height={148} radius={16} />
          {[0, 1, 2, 3].map((item) => <Skeleton key={item} height={54} radius={14} />)}
          <Skeleton height={48} radius={14} />
        </View>
      </Screen>
    );
  }
  if ((detailQuery.error as { code?: string } | null | undefined)?.code === 'NOT_FOUND') {
    return (
      <Screen testID="final-not-found">
        <Header title="Final Değerlendirmesi" showBack onBack={() => router.back()} />
        <EmptyState
          title="Final bulunamadı"
          description="Bu kurs için yayınlanmış bir final değerlendirmesi yok."
          icon="clipboard-outline"
          actionLabel="Kursa Dön"
          onAction={() => router.back()}
        />
      </Screen>
    );
  }
  if (detailQuery.error) {
    return (
      <Screen>
        <Header title="Final Değerlendirmesi" showBack onBack={() => router.back()} />
        <ErrorState
          message={(detailQuery.error as { safeMessage?: string }).safeMessage ?? 'Final değerlendirmesi okunamadı.'}
          onRetry={() => void detailQuery.refetch()}
        />
      </Screen>
    );
  }

  const header = (
    <Header
      title={phase === 'taking' ? 'Final Sınavı' : phase === 'result' ? 'Final Sonucu' : 'Final Değerlendirmesi'}
      showBack
      onBack={() => {
        if (phase === 'taking' && !confirmOpen) {
          setConfirmOpen(true);
          return;
        }
        if (phase !== 'start') {
          setPhase('start');
          setReceipt(null);
          return;
        }
        router.back();
      }}
    />
  );

  if (!detail) {
    return (
      <Screen scroll>
        {header}
        <EmptyState
          title="Final değerlendirmesi yok"
          description="Bu kurs için henüz yayınlanmış bir final değerlendirmesi bulunmuyor."
        />
      </Screen>
    );
  }

  if (phase === 'result' && receipt) {
    return (
      <Screen scroll>
        {header}
        <Card testID="final-result-card" elevated>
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
          <Text variant="body" tone="secondary">
            {receipt.score} / {receipt.maxScore} puan. Bu sonuç resmî final denemesidir; kurs tamamlanması ancak geçerli final ile sağlanır.
          </Text>
          <Button
            label="Finali Tekrar Çöz"
            variant="primary"
            size="md"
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
              onPress={() => router.push(`/course/${courseId}/completed` as never)}
              testID="final-open-completion"
            />
          ) : null}
        </Card>

        <View style={styles.stack}>
          {detail.questions.map((question, index) => {
            const outcome = receipt.outcomes.find((entry) => entry.questionId === question.id);
            return (
              <Card key={question.id} testID={`final-outcome-${question.id}`}>
                <View style={styles.badgeRow}>
                  <Badge label={`Soru ${index + 1}`} />
                  <Badge
                    label={outcome?.correct ? 'Doğru' : 'Yanlış'}
                    tone={outcome?.correct ? 'success' : 'danger'}
                  />
                  <Badge label={`${outcome?.pointsAwarded ?? 0}/${outcome?.maxPoints ?? question.points} puan`} />
                </View>
                <Text variant="body">{question.prompt}</Text>
                {outcome?.explanation ? (
                  <Text variant="caption" tone="secondary">{outcome.explanation}</Text>
                ) : null}
              </Card>
            );
          })}
        </View>

        <Button label="Kursa Dön" variant="secondary" size="md" onPress={() => router.back()} testID="final-back-to-course" />
      </Screen>
    );
  }

  if (phase === 'taking' && currentQuestion) {
    const answer = answers[currentQuestion.id];
    const answered = isAnswered(currentQuestion, answer);
    return (
      <Screen scroll>
        {header}
        <Card testID="final-progress-card">
          <View style={styles.rowBetween}>
            <Text variant="label" tone="secondary">
              Soru {currentIndex + 1} / {questions.length}
            </Text>
            <Text variant="label" tone="secondary">{answeredCount} yanıtlandı</Text>
          </View>
          <Progress value={Math.round(progress * 100)} label="Final ilerlemesi" />
          {message ? <Text variant="caption" tone="danger">{message}</Text> : null}
        </Card>

        <Card elevated testID={`final-question-${currentQuestion.id}`}>
          <View style={styles.badgeRow}>
            <Badge label={`${currentQuestion.points} puan`} tone="accent" />
            {answered ? <Badge label="Yanıtlandı" tone="success" /> : <Badge label="Yanıt bekliyor" tone="warning" />}
          </View>
          <Text variant="cardTitle">{currentQuestion.prompt}</Text>
          {renderDynamicQuestion(
            currentQuestion,
            answer,
            (payload) => setAnswers((previous) => ({ ...previous, [currentQuestion.id]: payload })),
            () => setAnswers((previous) => {
              const next = { ...previous };
              delete next[currentQuestion.id];
              return next;
            }),
            submitMutation.isPending,
          )}
        </Card>

        <View style={styles.navRow}>
          <Button
            label="Önceki"
            variant="secondary"
            size="md"
            disabled={currentIndex === 0}
            onPress={() => setCurrentIndex((index) => Math.max(0, index - 1))}
            testID="final-prev-btn"
          />
          {currentIndex < questions.length - 1 ? (
            <Button
              label="Sonraki"
              variant="secondary"
              size="md"
              disabled={!answered}
              onPress={() => setCurrentIndex((index) => Math.min(questions.length - 1, index + 1))}
              testID="final-next-btn"
            />
          ) : (
            <Button
              label={submitMutation.isPending ? 'Gönderiliyor…' : 'Finali Gönder'}
              variant="primary"
              size="md"
              disabled={!allAnswered || submitMutation.isPending}
              onPress={() => setConfirmOpen(true)}
              testID="final-submit-btn"
            />
          )}
        </View>
        {!allAnswered ? (
          <Text variant="caption" tone="secondary">
            Göndermek için tüm soruları yanıtlayın ({questions.length - answeredCount} kaldı).
          </Text>
        ) : null}

        <Dialog
          visible={confirmOpen}
          title="Finali gönder"
          message="Yanıtlarınız değerlendirilecek. Gönderdikten sonra bu deneme geçmişe kaydedilir."
          confirmLabel={submitMutation.isPending ? 'Gönderiliyor…' : 'Gönder'}
          cancelLabel="Vazgeç"
          onConfirm={() => submitMutation.mutate({ answers })}
          onCancel={() => setConfirmOpen(false)}
        />
      </Screen>
    );
  }

  const previousAttempts = historyQuery.data ?? [];
  const draftAnswers = draftQuery.data && draftQuery.data.state !== 'VERIFIED'
    ? Object.keys(draftQuery.data.answers).length
    : 0;

  return (
    <Screen scroll>
      {header}
      <Card elevated testID="final-start-card">
        <Text variant="pageTitle">{detail.final.title}</Text>
        {detail.final.description ? <Text variant="body" tone="secondary">{detail.final.description}</Text> : null}
        <View style={styles.badgeRow}>
          <Badge label={`${detail.final.questionCount} soru`} icon="help-circle-outline" />
          <Badge label={`Geçme: %${detail.final.passPercent}`} tone="accent" icon="trophy-outline" />
          {detail.final.timeLimitSeconds ? (
            <Badge label={`Süre: ${Math.round(detail.final.timeLimitSeconds / 60)} dk`} icon="time-outline" />
          ) : null}
        </View>
        <Text variant="caption" tone="secondary">
          Bu, modül quizlerinden ayrı bir kurs final değerlendirmesidir. Geçmek için en az %{detail.final.passPercent}
          {' '}puan gerekir; geçme koşulu tek başına bu değerlendirmeye uygulanır, modül quizleri ayrıca puanlanır.
        </Text>
        {draftAnswers > 0 ? (
          <Text variant="caption" tone="warning" testID="final-draft-notice">
            Yarım kalan denemeniz var ({draftAnswers} yanıt). Devam edebilirsiniz.
          </Text>
        ) : null}
        {message ? <Text variant="caption" tone="danger">{message}</Text> : null}
        <View style={styles.navRow}>
          <Button
            label={draftAnswers > 0 ? 'Devam Et' : 'Finale Başla'}
            variant="primary"
            size="lg"
            fullWidth
            onPress={resumeDraft}
            disabled={detail.final.questionCount === 0}
            testID="final-start-btn"
          />
        </View>
      </Card>

      <Text variant="sectionTitle">Geçmiş denemeler</Text>
      {historyQuery.isLoading ? <Skeleton height={80} /> : null}
      {historyQuery.error ? (
        <ErrorState
          message={(historyQuery.error as { safeMessage?: string }).safeMessage ?? 'Final geçmişi okunamadı.'}
          onRetry={() => void historyQuery.refetch()}
        />
      ) : null}
      {!historyQuery.isLoading && previousAttempts.length === 0 ? (
        <EmptyState title="Henüz final denemesi yok" description="İlk finalinizi başlattığınızda sonuçlar burada listelenir." />
      ) : null}
      {previousAttempts.map((attempt) => (
        <Card key={attempt.attemptId} testID={`final-history-${attempt.attemptId}`}>
          <View style={styles.rowBetween}>
            <View style={styles.flex1}>
              <Text variant="cardTitle">{attempt.finalTitle ?? attempt.title}</Text>
              <Text variant="caption" tone="secondary">
                {attempt.courseTitle ? `${attempt.courseTitle} · ` : ''}%{attempt.percent} · {new Date(attempt.submittedAt).toLocaleString(localeTag(getLanguage()))}
              </Text>
            </View>
            <Badge label={attempt.passed ? 'Geçti' : 'Kaldı'} tone={attempt.passed ? 'success' : 'danger'} />
            <Button
              label="Görüntüle"
              variant="secondary"
              size="md"
              loading={historyLoadingId === attempt.attemptId}
              onPress={() => void openHistoryAttempt(attempt.attemptId)}
              testID={`final-history-view-${attempt.attemptId}`}
            />
          </View>
        </Card>
      ))}

    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACING.md },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs, alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexWrap: 'wrap' },
  flex1: { flex: 1 },
});
