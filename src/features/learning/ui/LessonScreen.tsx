import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { useSafeBack } from '@/design-system/navigation/useSafeBack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CourseId, LessonDetail, LessonId, QuizId, UserId } from '@/contracts/models';
import type { LearningRepository } from '@/contracts/repositories';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { usePreferences, useUpdatePreferences } from '@/features/profile/hooks/useProfile';
import { LessonHighlightsPanel } from '@/features/learning/ui/LessonHighlightsPanel';
import { LessonNotesPanel } from '@/features/learning/ui/LessonNotesPanel';
import { LessonReportPanel } from '@/features/learning/ui/LessonReportPanel';
import { LessonToolbar } from '@/features/learning/ui/LessonToolbar';
import { SyncStatusBanner } from '@/features/offline/ui/SyncStatusBanner';
import { LessonFooter } from '@/features/learning/ui/LessonFooter';
import { useLessonDetail } from '@/features/courses/hooks/useCatalog';
import { sanitizeMediaUri } from '@/features/learning/domain/lessonContent';
import {
  useCompleteLesson,
  useMarkLessonStarted,
} from '@/features/learning/hooks/useLearning';
import { useReadingLineHeight, useReadingScale } from '@/features/learning/hooks/useReadingScale';
import { useStudySessionTracker } from '@/features/learning/hooks/useStudySessionTracker';
import { ReadingScaleControl } from '@/features/learning/ui/ReadingScaleControl';
import { useVideoPlayer } from '@/features/learning/hooks/useVideoPlayer';
import { useLessonBookmark } from '@/features/learning/hooks/useLessonBookmark';
import { useLessonHighlights } from '@/features/learning/hooks/useLessonHighlights';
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
  EmptyState,
  ErrorState,
  Header,
  Icon,
  OfflineBanner,
  ReadingScaleProvider,
  Screen,
  Segment,
  Snackbar,
  Text,
} from '@/design-system/primitives';
import { LessonReaderSkeleton } from '@/design-system/skeletons/ScreenSkeletons';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useContentRevealMotion } from '@/design-system/motion';
import { TR_STRINGS } from '@/localization';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useAuthGate } from '@/providers/AuthGateContext';
import { ThemeProvider, useTheme } from '@/providers/ThemeProvider';
import type { ThemeColors } from '@/design-system/tokens';
import {
  SEPIA_READING_PALETTE,
  readingProviderPreference as readingProviderPreferenceFor,
  resolveReadingMode,
} from '@/features/learning/readingTheme';

const HIGHLIGHTABLE_TYPES = new Set([
  'heading', 'paragraph', 'markdown', 'callout', 'key_concept', 'warning', 'quote',
  'bullets', 'steps', 'flashcards', 'summary', 'table', 'term', 'expandable', 'comparison', 'references',
]);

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
  const goBack = useSafeBack();
  const insets = useSafeAreaInsets();
  const metrics = useWindowSizeClass();
  const { resolvedMode } = useTheme();
  const { session } = useAuthGate();
  const { accountId, isOfflineCached } = usePersonalAccountScope(accountIdOverride);
  const online = useOnlineStatus();

  const appServices = useOptionalAppServices();
  const accountScope = appServices?.accountScope;
  const { scale: readingScale, setScale: setReadingScale } = useReadingScale(accountId);
  const { lineHeightScale: readingLineHeight, setLineHeightScale: setReadingLineHeight } = useReadingLineHeight(accountId);
  const [readingOpen, setReadingOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [highlightsOpen, setHighlightsOpen] = useState(false);
  const resolvedCatalogRepo = useMemo(
    () => catalogRepo ?? appServices?.catalog ?? getDefaultLearningCatalogRepo(),
    [catalogRepo, appServices],
  );
  const prefsRepo = useMemo(
    () => appServices?.profile ?? new SupabaseProfileRepository(),
    [appServices],
  );
  const preferencesQuery = usePreferences(prefsRepo, accountId);
  const updatePreferences = useUpdatePreferences(prefsRepo, accountId);

  const resolvedLearningRepo = useMemo(
    () => learningRepo ?? appServices?.learning ?? getDefaultLearningRepo(),
    [learningRepo, appServices],
  );

  const [resolvedCourseId, setResolvedCourseId] = useState(courseId);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolveAttempt, setResolveAttempt] = useState(0);
  useEffect(() => {
    if (courseId || !lessonId || !accountId) return;
    let active = true;
    void resolvedCatalogRepo.resolveLessonCourse(accountId, lessonId).then((result) => {
      if (!active) return;
      if (result.ok) setResolvedCourseId(result.data);
      else setResolveError(result.error.safeMessage);
    });
    return () => { active = false; };
  }, [accountId, courseId, lessonId, resolvedCatalogRepo, resolveAttempt]);

  const effectiveCourseId = courseId || resolvedCourseId;
  const detailQuery = useLessonDetail(resolvedCatalogRepo, accountId, effectiveCourseId, lessonId);
  const showLessonSkeleton = useDelayedLoading(detailQuery.isLoading);
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  useEffect(() => {
    if (!detailQuery.isLoading) return;
    const timer = setTimeout(() => setLoadTimedOut(true), 12000);
    return () => clearTimeout(timer);
  }, [detailQuery.isLoading, lessonId]);

  const markStartedMutation = useMarkLessonStarted(resolvedLearningRepo, accountId);
  const completeLessonMutation = useCompleteLesson(resolvedLearningRepo, accountId, effectiveCourseId);
  const [startedLocally, setStartedLocally] = useState(false);
  const [startedLocalOnly, setStartedLocalOnly] = useState(false);
  const [completedLocally, setCompletedLocally] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

  const detail = lessonDetailOverride ?? detailQuery.data ?? null;
  const effectiveCourseIdForBookmark = detail?.course.id ?? courseId;

  const { bookmarked, bookmarkBusy, toggleBookmark } = useLessonBookmark(accountId, lessonId, effectiveCourseIdForBookmark);
  const { highlights, saveHighlight, removeHighlight } = useLessonHighlights(accountId, lessonId);
  const { miniPlayer, handleMinimizeVideo, togglePlay: toggleMiniPlay, dismiss: dismissMini } = useVideoPlayer();

  useStudySessionTracker({ lessonId: lessonId ?? null, enabled: Boolean(accountId && detail) });
  const readingPreference = preferencesQuery.data?.readingTheme ?? 'system';
  const readingMode = resolveReadingMode(readingPreference, resolvedMode);
  const readingProviderPreference = readingProviderPreferenceFor(readingMode);
  const readingOverrides = readingPreference === 'sepia' ? SEPIA_READING_PALETTE : undefined;
  const showOfflineBanner = !online
    ? Boolean(detail)
    : isOffline || Boolean(session?.isOfflineCached || isOfflineCached) || isNetworkOrPendingError(detailQuery.error);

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
        onSuccess: (progress) => {
          setStartedLocally(true);
          setStartedLocalOnly(Boolean(progress.localOnly));
        },
        onError: (err) => setSnackbarMessage(err.safeMessage || TR_STRINGS.common.errorFallback),
      },
    );
  }, [detail, markStartedMutation]);

  const autoNextTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (autoNextTimerRef.current) {
        clearTimeout(autoNextTimerRef.current);
        autoNextTimerRef.current = null;
      }
    };
  }, []);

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
          const autoNext = preferencesQuery.data?.autoNextLesson;
          const nextLesson = detail.nextLesson;
          if (autoNext && nextLesson && detail.lesson.completionRule !== 'quiz_pass') {
            if (autoNextTimerRef.current) clearTimeout(autoNextTimerRef.current);
            autoNextTimerRef.current = setTimeout(() => {
              autoNextTimerRef.current = null;
              navigateToLesson(nextLesson.id);
            }, 650);
          }
        },
        onError: (err) => {
          setSnackbarMessage(err.safeMessage || TR_STRINGS.common.errorFallback);
        },
      },
    );
  }, [completeLessonMutation, detail, navigateToLesson, navigateToQuiz, preferencesQuery.data?.autoNextLesson]);

  const handleToggleBookmark = useCallback(async () => {
    const next = await toggleBookmark();
    setSnackbarMessage(next ? 'Ders kaydedildi.' : 'Ders kaydı güncellenemedi.');
  }, [toggleBookmark]);

  const handleSaveHighlight = useCallback(async (block: ExtendedLessonBlock) => {
    const msg = await saveHighlight(block);
    setSnackbarMessage(msg);
  }, [saveHighlight]);

  const contentReveal = useContentRevealMotion({ active: Boolean(detail) });

  if (!lessonDetailOverride && !courseId && !effectiveCourseId && resolveError) {
    return (
      <Screen testID="lesson-resolve-error">
        <Header title="Ders" showBack onBack={goBack} />
        <ErrorState
          message={resolveError}
          onRetry={() => {
            setResolvedCourseId('');
            setResolveAttempt((attempt) => attempt + 1);
          }}
        />
      </Screen>
    );
  }

  if (!lessonDetailOverride && !detailQuery.data && (!courseId && !effectiveCourseId || showLessonSkeleton)) {
    if (loadTimedOut) {
      return (
        <Screen testID="lesson-load-timeout">
          <Header title="Ders" showBack onBack={goBack} />
          <ErrorState
            message="Ders yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin."
            onRetry={() => {
              setLoadTimedOut(false);
              void detailQuery.refetch();
            }}
          />
        </Screen>
      );
    }
    return (
      <Screen testID="lesson-loading-state">
        <Header title="Ders Yükleniyor" showBack onBack={goBack} />
        <LessonReaderSkeleton />
      </Screen>
    );
  }

  if ((detailQuery.error as { code?: string } | null | undefined)?.code === 'NOT_FOUND') {
    return (
      <Screen testID="lesson-not-found-state">
        <Header title="Ders" showBack onBack={goBack} />
        <EmptyState
          title="Ders bulunamadı"
          description="Bu ders yayından kaldırılmış veya kurs erişiminiz sona ermiş olabilir."
          icon="document-text-outline"
          actionLabel="Kursları Keşfet"
          onAction={() => router.push('/(tabs)/explore')}
        />
      </Screen>
    );
  }
  if (!detail) {
    return (
      <Screen testID="lesson-error-state">
        <Header title="Ders" showBack onBack={goBack} />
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
  const isInProgress = startedLocally || detail.progress?.status === 'in_progress';
  const isCompactPhone = metrics.width < 360;
  const isCompactFooter = metrics.width < 430;
  const minTarget = getMinTouchTarget();
  const footerButtonHeight = Math.max(44, minTarget);
  const primaryLabel =
    detail.lesson.completionRule === 'quiz_pass'
      ? 'Sınava Geç'
      : isCompleted
        ? TR_STRINGS.learning.completed
        : 'Tamamla';

  return (
    <LessonThemeSurface
      preference={readingProviderPreference}
      overrides={readingOverrides}
      modeKey={`${readingPreference}:${readingProviderPreference}`}
    >
    {(colors) => {
      const surfaceBg = colors.surface ?? colors.surfaceElevated;
      const successBg = colors.successSubtle ?? colors.accent.subtle;
      const successFg = colors.success ?? colors.brand.primary;
      const footerBottomPad = Math.max(insets.bottom, SPACING.md);
      const scrollBottomClearance = footerBottomPad + footerButtonHeight + SPACING.xxxl;

      return (
    <Animated.View style={contentReveal.animatedStyle}>
    <View style={[styles.root, { backgroundColor: colors.canvas }]} testID="lesson-screen">
      <View style={styles.scrollRegion}>
      <Screen
        scroll
        maxWidth="reading"
        edges={['top', 'left', 'right']}
        safeBottomInset={scrollBottomClearance}
      >
        <Header
          title="Ders Okuyucu"
          centerTitle
          showBack
          onBack={goBack}
          rightSlot={
            <Pressable
              testID="lesson-reading-settings"
              accessibilityRole="button"
              accessibilityLabel="Okuma ayarları"
              onPress={() => setReadingOpen(true)}
              style={({ pressed }) => [
                styles.readingSettingsBtn,
                {
                  width: minTarget,
                  height: minTarget,
                  backgroundColor: surfaceBg,
                  borderColor: colors.border.subtle,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Text variant="button" tone="primary">
                Aa
              </Text>
            </Pressable>
          }
        />

        <OfflineBanner visible={showOfflineBanner} />

        <Card testID="lesson-intro-card">
          {detail.lesson.estimatedMinutes !== null || isCompleted ? <View style={styles.badgeRow}>
            {detail.lesson.estimatedMinutes !== null ? (
              <Badge
                label={TR_STRINGS.learning.durationMinutes(detail.lesson.estimatedMinutes)}
                icon="time-outline"
              />
            ) : null}
            {isCompleted ? (
              <Badge label={TR_STRINGS.learning.completed} tone="success" icon="checkmark-circle" />
            ) : null}
          </View> : null}

          <Text variant="bodySmall" tone="secondary">{detail.module.name}</Text>
          <Text variant="pageTitle">{detail.lesson.title}</Text>

          {detail.lesson.objective ? (
            <View
              testID="lesson-objective-card"
              style={[
                styles.objectiveBox,
                { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle },
              ]}
            >
              <Text variant="label" tone="secondary">
                Ders Hedefi
              </Text>
              <Text variant="body">{detail.lesson.objective}</Text>
            </View>
          ) : null}

          {!isCompleted && !isInProgress ? (
            <Button
              testID="lesson-start-resume-btn"
              label={TR_STRINGS.learning.start}
              variant="secondary"
              size="md"
              loading={markStartedMutation.isPending}
              onPress={handleStartOrResume}
            />
          ) : null}
          {startedLocalOnly ? <SyncStatusBanner state="local_saved" testID="lesson-local-only-banner" /> : null}
        </Card>

        <LessonToolbar
          bookmarked={bookmarked}
          bookmarkBusy={bookmarkBusy}
          highlightsCount={highlights.length}
          isCompactPhone={isCompactPhone}
          colors={colors}
          onToggleBookmark={() => void handleToggleBookmark()}
          onOpenHighlights={() => setHighlightsOpen(true)}
          onOpenNotes={() => setNotesOpen(true)}
          onOpenReport={() => setReportOpen(true)}
        />

        <ReadingScaleProvider scale={readingScale} lineHeightScale={readingLineHeight}>
          <View style={styles.blocksStack}>
            {omitLeadingHeadingRepeatingTitle(
              detail.blocks.map((block) => block as ExtendedLessonBlock),
              detail.lesson.title,
            ).map((block) => {
              const renderer = (
                <LessonBlockRenderer
                  block={block}
                  learningRepo={resolvedLearningRepo}
                  initialVideoPositionSeconds={detail.progress?.positionSeconds ?? 0}
                  initialVideoRevision={currentVideoRevision}
                  initialVideoPlaybackRate={preferencesQuery.data?.defaultVideoSpeed ?? 1}
                  onCopyCode={onCopyCode}
                  onOpenQuiz={navigateToQuiz}
                  onMinimizeVideo={handleMinimizeVideo}
                />
              );
              return HIGHLIGHTABLE_TYPES.has(block.type) ? (
                <Pressable
                  key={block.id}
                  onLongPress={() => void handleSaveHighlight(block)}
                  delayLongPress={450}
                  accessibilityRole="button"
                  accessibilityHint="İçeriği vurgulamak için uzun basın"
                >
                  {renderer}
                </Pressable>
              ) : (
                <View key={block.id}>{renderer}</View>
              );
            })}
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
      </Screen>
      </View>

      <MiniVideoPlayer
        visible={Boolean(miniPlayer?.visible)}
        title={miniPlayer?.title ?? 'Ders Videosu'}
        isPlaying={Boolean(miniPlayer?.isPlaying)}
        positionSeconds={miniPlayer?.positionSeconds ?? 0}
        bottomInset={footerBottomPad + footerButtonHeight + SPACING.lg}
        onTogglePlay={toggleMiniPlay}
        onExpand={dismissMini}
        onDismiss={dismissMini}
      />

      <LessonFooter
        detail={detail}
        isCompleted={isCompleted}
        isCompactFooter={isCompactFooter}
        footerButtonHeight={footerButtonHeight}
        footerBottomPad={footerBottomPad}
        gutter={metrics.gutter}
        readingMaxWidth={metrics.readingMaxWidth}
        completeMutationPending={completeLessonMutation.isPending}
        primaryLabel={primaryLabel}
        surfaceElevatedColor={colors.surfaceElevated}
        borderColor={colors.border.subtle}
        successBg={successBg}
        successFg={successFg}
        onPrev={() => {
          if (detail.previousLesson) navigateToLesson(detail.previousLesson.id);
        }}
        onNext={() => {
          if (detail.nextLesson) navigateToLesson(detail.nextLesson.id);
        }}
        onCompleteOrQuiz={handleCompleteOrQuiz}
      />

      <LessonHighlightsPanel
        visible={highlightsOpen}
        onClose={() => setHighlightsOpen(false)}
        highlights={highlights}
        onRemoveHighlight={removeHighlight}
      />

      <BottomSheet visible={readingOpen} title="Okuma Ayarları" onClose={() => setReadingOpen(false)}>
        <View style={{ gap: SPACING.md }}>
          <ReadingScaleControl
            scale={readingScale}
            onChange={setReadingScale}
            lineHeightScale={readingLineHeight}
            onLineHeightChange={setReadingLineHeight}
            label="Yazı boyutu"
            testID="lesson-reading-size"
          />
          <Text variant="label" tone="secondary">Okuma teması</Text>
          <Segment
            options={[
              { value: 'system', label: 'Sistem' },
              { value: 'light', label: 'Açık' },
              { value: 'dark', label: 'Koyu' },
              { value: 'sepia', label: 'Sepya' },
            ]}
            value={readingPreference}
            onChange={(next) => updatePreferences.mutate({ readingTheme: next as 'system' | 'light' | 'dark' | 'sepia' })}
            testID="lesson-reading-theme"
          />
          <Button
            label="Varsayılana dön"
            variant="secondary"
            size="md"
            fullWidth
            onPress={() => {
              setReadingScale(1);
              setReadingLineHeight(1);
              updatePreferences.mutate({ readingTheme: 'system' });
            }}
            testID="lesson-reading-reset"
          />
        </View>
      </BottomSheet>

      <LessonNotesPanel
        visible={notesOpen}
        onClose={() => setNotesOpen(false)}
        accountId={accountId}
        lessonId={lessonId}
        courseId={detail?.course.id ?? courseId}
        accountScope={accountScope}
        onStatusMessage={(msg) => setSnackbarMessage(msg)}
      />

      <LessonReportPanel
        visible={reportOpen}
        onClose={() => setReportOpen(false)}
        accountId={accountId}
        courseId={detail?.course.id ?? courseId}
        lessonId={lessonId}
        appServices={appServices}
      />

      <Snackbar
        visible={Boolean(snackbarMessage)}
        message={snackbarMessage ?? ''}
        actionLabel={TR_STRINGS.common.close}
        onAction={() => setSnackbarMessage(null)}
      />
    </View>
    </Animated.View>
      );
    }}
    </LessonThemeSurface>
  );
}

function LessonThemeSurface({
  preference,
  overrides,
  modeKey,
  children,
}: {
  readonly preference: 'light' | 'dark';
  readonly overrides: Partial<ThemeColors> | undefined;
  readonly modeKey: string;
  readonly children: (colors: ThemeColors) => React.ReactNode;
}) {
  return (
    <ThemeProvider key={modeKey} initialPreference={preference} colorOverrides={overrides}>
      <LessonThemeConsumer>{children}</LessonThemeConsumer>
    </ThemeProvider>
  );
}

function LessonThemeConsumer({ children }: { readonly children: (colors: ThemeColors) => React.ReactNode }) {
  const { colors } = useTheme();
  return <>{children(colors)}</>;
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
  readingSettingsBtn: {
    borderRadius: RADIUS.pill,
    borderWidth: BORDER_WIDTH.thin,
    alignItems: 'center',
    justifyContent: 'center',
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
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.hairline,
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
    minWidth: 0,
  },
});
