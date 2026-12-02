import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import type { CourseId, LessonDetail, LessonId, QuizId, UserId } from '@/contracts/models';
import type { LearningRepository } from '@/contracts/repositories';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { useLessonDetail } from '@/features/courses/hooks/useCatalog';
import { sanitizeMediaUri } from '@/features/learning/domain/lessonContent';
import {
  useCompleteLesson,
  useMarkLessonStarted,
} from '@/features/learning/hooks/useLearning';
import { useReadingScale } from '@/features/learning/hooks/useReadingScale';
import { ReadingScaleControl } from '@/features/learning/ui/ReadingScaleControl';
import {
  LessonBlockRenderer,
  omitLeadingHeadingRepeatingTitle,
  type ExtendedLessonBlock,
} from '@/features/learning/ui/LessonBlockRenderer';
import {
  createLearningOpId,
  getDefaultLearningCatalogRepo,
  getDefaultLearningRepo,
  isNetworkOrPendingError,
} from '@/features/learning/ui/learningUiHelpers';
import { MiniVideoPlayer } from '@/features/media/ui/MiniVideoPlayer';
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  Chip,
  ErrorState,
  Header,
  Icon,
  OfflineBanner,
  ReadingScaleProvider,
  Screen,
  Skeleton,
  Snackbar,
  Text,
  TextField,
} from '@/design-system/primitives';
import {
  CONTENT_REPORT_CATEGORIES,
  type ContentReportCategory,
} from '@/features/learning/data/localContentReportHttpRepository';
import { SPACING } from '@/design-system/tokens';
import { TR_STRINGS } from '@/localization';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';

export interface LessonScreenProps {
  courseId: CourseId;
  lessonId: LessonId;
  catalogRepo?: SupabaseCatalogRepository;
  learningRepo?: LearningRepository;
  accountIdOverride?: UserId | null;
  lessonDetailOverride?: LessonDetail;
  isOffline?: boolean;
  onCopyCode?: (code: string) => void | Promise<void>;
}

/**
 * Full-featured Lesson Reader screen: intro/objective, typed blocks with URI validation,
 * video & mini-player lifecycle, and policy-aware completion bar.
 */
export function LessonScreen(props: LessonScreenProps) {
  return <LessonScreenContent key={JSON.stringify([props.courseId, props.lessonId])} {...props} />;
}

function LessonScreenContent({
  courseId,
  lessonId,
  catalogRepo,
  learningRepo,
  accountIdOverride,
  lessonDetailOverride,
  isOffline = false,
  onCopyCode,
}: LessonScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { session } = useAuthGate();
  const accountId =
    accountIdOverride !== undefined ? accountIdOverride : (session?.user.id ?? null);

  const appServices = useOptionalAppServices();
  const { scale: readingScale, setScale: setReadingScale } = useReadingScale(accountId);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportCategory, setReportCategory] = useState<ContentReportCategory>('typo');
  const [reportMessage, setReportMessage] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportStatus, setReportStatus] = useState<string | null>(null);
  const submitReport = async () => {
    const reportRepo = appServices?.contentReports;
    if (!reportRepo || reportBusy) return;
    setReportBusy(true);
    setReportStatus(null);
    try {
      const result = await reportRepo.submit({ category: reportCategory, message: reportMessage, courseId, lessonId });
      if (!result.ok) { setReportStatus(result.error.safeMessage); return; }
      setReportMessage('');
      setReportStatus('Bildiriminiz alındı. Teşekkürler.');
    } finally {
      setReportBusy(false);
    }
  };
  const resolvedCatalogRepo = useMemo(
    () => catalogRepo ?? appServices?.catalog ?? getDefaultLearningCatalogRepo(),
    [catalogRepo, appServices],
  );
  const resolvedLearningRepo = useMemo(
    () => learningRepo ?? appServices?.learning ?? getDefaultLearningRepo(),
    [learningRepo, appServices],
  );

  const detailQuery = useLessonDetail(resolvedCatalogRepo, accountId, courseId, lessonId);
  const markStartedMutation = useMarkLessonStarted(resolvedLearningRepo);
  const completeLessonMutation = useCompleteLesson(resolvedLearningRepo, accountId, courseId);
  const completionIntentQuery = useQuery({
    queryKey: ['account', accountId, 'learning', 'completion-intent', lessonId],
    enabled: Boolean(accountId && appServices?.getLessonCompletionIntent),
    queryFn: async () => {
      const result = await appServices!.getLessonCompletionIntent(accountId!, lessonId);
      if (!result.ok) throw result.error;
      return result.data;
    },
    retry: false,
    refetchInterval: (query) => query.state.data ? 5000 : false,
  });
  const hadCompletionIntent = useRef(false);
  const refetchLesson = detailQuery.refetch;
  useEffect(() => {
    if (completionIntentQuery.data) hadCompletionIntent.current = true;
    else if (completionIntentQuery.data === null && hadCompletionIntent.current) {
      hadCompletionIntent.current = false;
      void refetchLesson();
    }
  }, [completionIntentQuery.data, refetchLesson]);

  const [startedLocally, setStartedLocally] = useState(false);
  const [completedLocally, setCompletedLocally] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [miniPlayer, setMiniPlayer] = useState<{
    visible: boolean;
    title: string;
    positionSeconds: number;
    isPlaying: boolean;
  } | null>(null);

  const detail = lessonDetailOverride ?? detailQuery.data ?? null;
  const showOfflineBanner =
    isOffline || Boolean(session?.isOfflineCached) || isNetworkOrPendingError(detailQuery.error);

  const navigateToQuiz = useCallback(
    (quizId: QuizId) => {
      if (!detail) return;
      router.push({
        pathname: '/quiz/[id]',
        params: {
          id: quizId,
          courseId: detail.course.id,
          lessonId: detail.lesson.id,
          nextLessonId: detail.nextLesson?.id ?? '',
        },
      });
    },
    [detail, router],
  );

  const navigateToLesson = useCallback(
    (targetLessonId: LessonId) => {
      if (!detail) return;
      router.replace({
        pathname: '/lesson/[id]',
        params: { id: targetLessonId, courseId: detail.course.id },
      });
    },
    [detail, router],
  );

  const handleStartOrResume = useCallback(() => {
    if (!detail) return;
    markStartedMutation.mutate(
      {
        lessonId: detail.lesson.id,
        operationId: createLearningOpId('lesson-start'),
      },
      {
        onSuccess: () => setStartedLocally(true),
        onError: (err) => setSnackbarMessage(err.safeMessage || TR_STRINGS.common.errorFallback),
      },
    );
  }, [detail, markStartedMutation]);

  const handleCompleteOrQuiz = useCallback(() => {
    if (!detail) return;
    if (detail.lesson.completionRule === 'quiz_pass') {
      if (detail.quiz) {
        navigateToQuiz(detail.quiz.id);
      } else {
        setSnackbarMessage('Bu dersi tamamlamak için bağlı sınavı geçmelisiniz.');
      }
      return;
    }

    completeLessonMutation.mutate(
      {
        lessonId: detail.lesson.id,
        operationId: createLearningOpId('lesson-complete'),
        courseId: detail.course.id,
      },
      {
        onSuccess: () => {
          setCompletedLocally(true);
          setSnackbarMessage('Ders tamamlandı');
        },
        onError: (err) => {
          setSnackbarMessage(err.safeMessage || TR_STRINGS.common.errorFallback);
          if (err.code === 'PENDING') void completionIntentQuery.refetch();
        },
      },
    );
  }, [completeLessonMutation, completionIntentQuery, detail, navigateToQuiz]);

  if (!lessonDetailOverride && detailQuery.isLoading) {
    return (
      <Screen testID="lesson-loading-state">
        <Header title="Ders Yükleniyor" showBack onBack={() => router.back()} />
        <Skeleton height={120} />
        <Skeleton height={220} />
        <Skeleton height={80} />
      </Screen>
    );
  }

  if (!detail) {
    return (
      <Screen testID="lesson-error-state">
        <Header title="Ders" showBack onBack={() => router.back()} />
        <ErrorState
          message={
            detailQuery.error?.safeMessage ||
            (!courseId.trim()
              ? 'Ders açmak için kurs bilgisi gereklidir.'
              : TR_STRINGS.common.errorFallback)
          }
          onRetry={courseId.trim() ? () => void detailQuery.refetch() : undefined}
        />
      </Screen>
    );
  }

  const currentVideoRevision = Math.max(
    detail.progress?.revision ?? 0,
    markStartedMutation.data?.revision ?? 0,
  );
  const isCompleted = completedLocally || detail.progress?.status === 'completed';
  const completionIntent = completionIntentQuery.data;
  const completionFailed = !isCompleted && (completionIntent?.status === 'CONFLICT' || completionIntent?.status === 'TERMINAL');
  const completionPending = !isCompleted && Boolean(completionIntent && ['PENDING', 'IN_FLIGHT', 'RETRYABLE'].includes(completionIntent.status));
  const isInProgress = startedLocally || detail.progress?.status === 'in_progress';
  const primaryLabel =
    detail.lesson.completionRule === 'quiz_pass'
      ? 'Sınava Geç'
      : isCompleted
        ? TR_STRINGS.learning.completed
        : 'Tamamla';

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="lesson-screen">
      <Screen
        scroll
        maxWidth="reading"
        edges={['top', 'left', 'right']}
        safeBottomInset={insets.bottom + 84}
      >
        <Header
          title={detail.lesson.title}
          subtitle={detail.module.name}
          showBack
          onBack={() => router.back()}
        />

        <OfflineBanner visible={showOfflineBanner} />

        <Card testID="lesson-intro-card" elevated>
          <View style={styles.badgeRow}>
            <Badge label={detail.module.name} tone="accent" />
            {detail.lesson.estimatedMinutes !== null ? (
              <Badge
                label={TR_STRINGS.learning.durationMinutes(detail.lesson.estimatedMinutes)}
                icon="time-outline"
              />
            ) : null}
            {isCompleted ? (
              <Badge label={TR_STRINGS.learning.completed} tone="success" icon="checkmark-circle" />
            ) : null}
          </View>

          <Text variant="pageTitle">{detail.lesson.title}</Text>

          {detail.lesson.objective ? (
            <View
              testID="lesson-objective-card"
              style={[styles.objectiveBox, { backgroundColor: colors.surfaceMuted }]}
            >
              <Text variant="label" tone="secondary">
                Ders Hedefi
              </Text>
              <Text variant="body">{detail.lesson.objective}</Text>
            </View>
          ) : null}

          {!isCompleted ? (
            <Button
              testID="lesson-start-resume-btn"
              label={isInProgress ? TR_STRINGS.learning.resume : TR_STRINGS.learning.start}
              variant="secondary"
              size="md"
              loading={markStartedMutation.isPending}
              onPress={handleStartOrResume}
            />
          ) : null}
        </Card>

        <ReadingScaleControl
          scale={readingScale}
          onChange={setReadingScale}
          testID="lesson-reading-size"
        />

        <ReadingScaleProvider scale={readingScale}>
          <View style={styles.blocksStack}>
            {omitLeadingHeadingRepeatingTitle(
              detail.blocks.map((block) => block as ExtendedLessonBlock),
              detail.lesson.title,
            ).map((block) => (
                <LessonBlockRenderer
                  key={block.id}
                  block={block}
                  learningRepo={resolvedLearningRepo}
                  initialVideoPositionSeconds={detail.progress?.positionSeconds ?? 0}
                  initialVideoRevision={currentVideoRevision}
                  onCopyCode={onCopyCode}
                  onOpenQuiz={navigateToQuiz}
                  onMinimizeVideo={(state) =>
                    setMiniPlayer({
                      visible: true,
                      title: state.title,
                      positionSeconds: state.positionSeconds,
                      isPlaying: state.isPlaying,
                    })
                  }
                />
              ))}
          </View>
        </ReadingScaleProvider>

        {detail.assets.length > 0 ? (
          <View style={styles.blocksStack}>
            <Text variant="sectionTitle">Ders Kaynakları</Text>
            {detail.assets.map((asset) => {
              const safeAssetUri = sanitizeMediaUri(asset.uri);
              return (
                <Card key={asset.id} testID={`lesson-asset-${asset.id}`}>
                  <View style={styles.assetRow}>
                    <Icon name="attach-outline" size={20} tone="accent" />
                    <Text variant="label" style={styles.flex1}>
                      {asset.kind}
                    </Text>
                    {safeAssetUri && /^https?:\/\//i.test(safeAssetUri) ? (
                      <Button
                        label="Aç"
                        variant="secondary"
                        size="md"
                        onPress={() => {
                          void Linking.openURL(safeAssetUri).catch(() => setSnackbarMessage('Kaynak açılamadı.'));
                        }}
                      />
                    ) : (
                      <Badge label={safeAssetUri ? 'Kaynak kullanılamıyor' : 'Güvensiz URI'} tone="warning" />
                    )}
                  </View>
                </Card>
              );
            })}
          </View>
        ) : null}

        {detail.quiz ? (
          <Card testID="lesson-quiz-banner" style={{ borderColor: colors.accent.primary }}>
            <View style={styles.assetRow}>
              <View style={styles.flex1}>
                <Text variant="cardTitle">{detail.quiz.title}</Text>
                <Text variant="caption" tone="secondary">
                  {detail.quiz.questionCount} soru · Geçme %{detail.quiz.passPercent}
                </Text>
              </View>
              <Button
                testID="lesson-quiz-cta"
                label="Sınava Geç"
                size="md"
                onPress={() => navigateToQuiz(detail.quiz!.id)}
              />
            </View>
          </Card>
        ) : null}
        <Button
          testID="lesson-report-toggle"
          label="İçerik hatası bildir"
          variant="ghost"
          size="md"
          leadingIcon="flag-outline"
          onPress={() => { setReportStatus(null); setReportOpen(true); }}
        />
      </Screen>

      <MiniVideoPlayer
        visible={Boolean(miniPlayer?.visible)}
        title={miniPlayer?.title ?? 'Ders Videosu'}
        isPlaying={Boolean(miniPlayer?.isPlaying)}
        positionSeconds={miniPlayer?.positionSeconds ?? 0}
        bottomInset={insets.bottom + 76}
        onTogglePlay={() =>
          setMiniPlayer((prev) => (prev ? { ...prev, isPlaying: !prev.isPlaying } : prev))
        }
        onExpand={() => setMiniPlayer(null)}
        onDismiss={() => setMiniPlayer(null)}
      />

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
        {completionFailed ? <Text testID="lesson-completion-failed" tone="secondary">Ders tamamlanması senkronize edilemedi. Erişiminizi kontrol edin.</Text> : null}
        {completionIntentQuery.isError ? <Text testID="lesson-completion-status-error" tone="secondary">Senkronizasyon durumu okunamadı.</Text> : null}
        <Button
          testID="lesson-prev-btn"
          label="Önceki"
          variant="secondary"
          size="md"
          disabled={!detail.previousLesson}
          onPress={() => {
            if (detail.previousLesson) navigateToLesson(detail.previousLesson.id);
          }}
        />
        <Button
          testID="lesson-complete-or-quiz-btn"
          label={completionPending ? 'Senkronizasyon bekliyor' : completionFailed ? 'Tekrar dene' : primaryLabel}
          size="md"
          loading={completeLessonMutation.isPending}
          disabled={detail.lesson.completionRule === 'view' && (isCompleted || completionPending || completionIntentQuery.isError || (Boolean(accountId && appServices?.getLessonCompletionIntent) && completionIntentQuery.isLoading))}
          onPress={handleCompleteOrQuiz}
          style={styles.flex1}
        />
        <Button
          testID="lesson-next-btn"
          label="Sonraki"
          variant="secondary"
          size="md"
          disabled={!detail.nextLesson}
          onPress={() => {
            if (detail.nextLesson) navigateToLesson(detail.nextLesson.id);
          }}
        />
      </View>


      <BottomSheet visible={reportOpen} title="İçerik Hatası Bildir" onClose={() => setReportOpen(false)}>
        <View style={{ gap: SPACING.sm }}>
          <Text variant="caption" tone="secondary">Bildiriminiz bu ders ve içerik sürümüyle ilişkilendirilir.</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs }}>
            {CONTENT_REPORT_CATEGORIES.map((category) => (
              <Chip
                key={category}
                label={{
                  wrong_info: 'Yanlış bilgi', typo: 'Yazım hatası', video: 'Video', code: 'Kod örneği',
                  quiz: 'Sınav sorusu', media: 'Görsel/materyal', other: 'Diğer',
                }[category]}
                selected={reportCategory === category}
                onPress={() => setReportCategory(category)}
              />
            ))}
          </View>
          <TextField
            label="Açıklama"
            value={reportMessage}
            onChangeText={setReportMessage}
            multiline
            maxLength={2000}
            placeholder="Hatayı kısaca açıklayın"
          />
          {reportStatus ? <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">{reportStatus}</Text> : null}
          <Button
            label="Bildirimi Gönder"
            variant="primary"
            size="lg"
            loading={reportBusy}
            disabled={reportBusy || reportMessage.trim().length < 5 || !accountId}
            onPress={() => void submitReport()}
            testID="lesson-report-submit"
          />
        </View>
      </BottomSheet>

      <Snackbar
        visible={Boolean(snackbarMessage)}
        message={snackbarMessage ?? ''}
        actionLabel={TR_STRINGS.common.close}
        onAction={() => setSnackbarMessage(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  objectiveBox: {
    marginTop: SPACING.md,
    marginBottom: SPACING.md,
    padding: SPACING.md,
    borderRadius: 12,
    gap: SPACING.xs,
  },
  blocksStack: {
    gap: SPACING.md,
  },
  assetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  flex1: {
    flex: 1,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
  },
});
