import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CourseId, LessonDetail, LessonId, QuizId, UserId } from '@/contracts/models';
import type { LearningRepository } from '@/contracts/repositories';
import type { SupabaseCatalogRepository } from '@/features/courses/data/supabaseCatalogRepository';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { usePreferences, useUpdatePreferences } from '@/features/profile/hooks/useProfile';
import { deleteLessonNote, getLessonNote, saveLessonNote, type LessonNote } from '@/features/learning/data/learningNotesRepository';
import { isLessonBookmarked, setLessonBookmark } from '@/features/learning/data/lessonBookmarksRepository';
import { addLessonHighlight, deleteLessonHighlight, listLessonHighlights, type LessonHighlight } from '@/features/learning/data/lessonHighlightsRepository';
import { useLessonDetail } from '@/features/courses/hooks/useCatalog';
import { sanitizeMediaUri } from '@/features/learning/domain/lessonContent';
import {
  useCompleteLesson,
  useMarkLessonStarted,
} from '@/features/learning/hooks/useLearning';
import { useReadingLineHeight, useReadingScale } from '@/features/learning/hooks/useReadingScale';
import { useStudySessionTracker } from '@/features/learning/hooks/useStudySessionTracker';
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
  Dialog,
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
  TextField,
} from '@/design-system/primitives';
import { LessonReaderSkeleton } from '@/design-system/skeletons/ScreenSkeletons';
import {
  CONTENT_REPORT_CATEGORIES,
  type ContentReportCategory,
} from '@/features/learning/domain/studentExtrasTypes';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useContentRevealMotion } from '@/design-system/motion';
import { TR_STRINGS } from '@/localization';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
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

function highlightSnippet(block: ExtendedLessonBlock): string {
  const value = block as unknown as Record<string, unknown>;
  for (const key of ['text', 'title', 'prompt']) {
    if (typeof value[key] === 'string' && (value[key] as string).trim()) return (value[key] as string).slice(0, 400);
  }
  if (Array.isArray(value.points)) {
    return value.points.filter((item): item is string => typeof item === 'string').join(' · ').slice(0, 400);
  }
  if (Array.isArray(value.headers) && Array.isArray(value.rows)) {
    return [...value.headers, ...value.rows.flat()].filter((item): item is string => typeof item === 'string').join(' | ').slice(0, 400);
  }
  return 'Ders içeriği';
}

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
  const metrics = useWindowSizeClass();
  const { resolvedMode } = useTheme();
  const { session } = useAuthGate();
  const { accountId, isOfflineCached } = usePersonalAccountScope(accountIdOverride);
  const online = useOnlineStatus();

  const appServices = useOptionalAppServices();
  const accountScope = appServices?.accountScope;
  const { scale: readingScale, setScale: setReadingScale } = useReadingScale(accountId);
  const { lineHeightScale: readingLineHeight, setLineHeightScale: setReadingLineHeight } = useReadingLineHeight(accountId);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportCategory, setReportCategory] = useState<ContentReportCategory>('typo');
  const [reportMessage, setReportMessage] = useState('');
  const [readingOpen, setReadingOpen] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportStatus, setReportStatus] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [deleteNoteOpen, setDeleteNoteOpen] = useState(false);
  const [note, setNote] = useState<LessonNote | null>(null);
  const [noteBody, setNoteBody] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteStatus, setNoteStatus] = useState<string | null>(null);
  const [bookmarked, setBookmarked] = useState(false);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [highlights, setHighlights] = useState<LessonHighlight[]>([]);
  const [highlightsOpen, setHighlightsOpen] = useState(false);
  const [highlightBusy, setHighlightBusy] = useState(false);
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
  const prefsRepo = useMemo(
    () => appServices?.profile ?? new SupabaseProfileRepository(),
    [appServices],
  );
  const preferencesQuery = usePreferences(prefsRepo, accountId);
  const updatePreferences = useUpdatePreferences(prefsRepo, accountId);
  useEffect(() => {
    if (!accountId || !lessonId) return;
    let active = true;
    void listLessonHighlights(accountId, lessonId)
      .then((items) => { if (active) setHighlights(items); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [accountId, lessonId]);

  const saveHighlight = async (block: ExtendedLessonBlock) => {
    if (!accountId || highlightBusy) return;
    setHighlightBusy(true);
    try {
      const snippet = highlightSnippet(block);
      await addLessonHighlight({ userId: accountId, lessonId, blockId: block.id, snippet });
      setHighlights(await listLessonHighlights(accountId, lessonId));
      setSnackbarMessage('İçerik vurgulandı.');
    } catch {
      setSnackbarMessage('Vurgu kaydedilemedi.');
    } finally {
      setHighlightBusy(false);
    }
  };

  const removeHighlight = async (highlight: LessonHighlight) => {
    if (!accountId) return;
    await deleteLessonHighlight(accountId, highlight.id).catch(() => undefined);
    setHighlights(await listLessonHighlights(accountId, lessonId).catch(() => []));
  };

  useEffect(() => {
    if (!accountId || !lessonId) return;
    let active = true;
    void isLessonBookmarked(accountId, lessonId)
      .then((saved) => { if (active) setBookmarked(saved); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [accountId, lessonId]);

  const toggleBookmark = async () => {
    if (!accountId || bookmarkBusy) return;
    setBookmarkBusy(true);
    try {
      const next = !bookmarked;
      await setLessonBookmark({ userId: accountId, lessonId, courseId: detail?.course.id ?? courseId, saved: next });
      setBookmarked(next);
      setSnackbarMessage(next ? 'Ders kaydedildi.' : 'Ders kaydı kaldırıldı.');
    } catch {
      setSnackbarMessage('Ders kaydı güncellenemedi.');
    } finally {
      setBookmarkBusy(false);
    }
  };

  useEffect(() => {
    if (!accountId || !lessonId) return;
    let active = true;
    void getLessonNote(accountId, lessonId, accountScope)
      .then((existing) => {
        if (!active) return;
        setNote(existing);
        setNoteBody(existing?.body ?? '');
      })
      .catch(() => {
        if (active && notesOpen) setNoteStatus('Not yüklenemedi.');
      });
    return () => { active = false; };
    }, [notesOpen, accountId, lessonId, accountScope]);

  const saveNote = async () => {
    if (!accountId || !noteBody.trim()) return;
    setNoteBusy(true);
    setNoteStatus(null);
    try {
      const saved = await saveLessonNote({
        userId: accountId,
        courseId: detail?.course.id ?? courseId,
        lessonId,
        body: noteBody.trim(),
        existing: note,
      }, accountScope);
      setNote(saved);
      setNoteStatus('Not kaydedildi.');
    } catch {
      setNoteStatus('Not kaydedilemedi.');
    } finally {
      setNoteBusy(false);
    }
  };

  const removeNote = async () => {
    if (!accountId || !note) return;
    setNoteBusy(true);
    try {
      await deleteLessonNote(accountId, note.id, accountScope);
      setNote(null);
      setNoteBody('');
      setNoteStatus('Not silindi.');
    } catch {
      setNoteStatus('Not silinemedi.');
    } finally {
      setNoteBusy(false);
    }
  };

  const resolvedLearningRepo = useMemo(
    () => learningRepo ?? appServices?.learning ?? getDefaultLearningRepo(),
    [learningRepo, appServices],
  );

  // The lesson route may arrive without a courseId (older deep links / quiz
  // hand-offs). Resolve it from the hosted curriculum instead of leaving the
  // query disabled forever (which caused an endless loading state).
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
    return () => {
      active = false;
    };
  }, [accountId, courseId, lessonId, resolvedCatalogRepo, resolveAttempt]);
  const effectiveCourseId = courseId || resolvedCourseId;
  const detailQuery = useLessonDetail(resolvedCatalogRepo, accountId, effectiveCourseId, lessonId);
  // Watchdog so a stalled request can never leave the reader on an endless skeleton.
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  useEffect(() => {
    if (!detailQuery.isLoading) return;
    const timer = setTimeout(() => setLoadTimedOut(true), 12000);
    return () => clearTimeout(timer);
  }, [detailQuery.isLoading, lessonId]);
  const markStartedMutation = useMarkLessonStarted(resolvedLearningRepo, accountId);
  const completeLessonMutation = useCompleteLesson(resolvedLearningRepo, accountId, effectiveCourseId);
  const [startedLocally, setStartedLocally] = useState(false);
  const [completedLocally, setCompletedLocally] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [miniPlayer, setMiniPlayer] = useState<{
    visible: boolean;
    title: string;
    positionSeconds: number;
    isPlaying: boolean;
  } | null>(null);

  const handleMinimizeVideo = (state: { title: string; positionSeconds: number; isPlaying: boolean }) => {
    setMiniPlayer({
      visible: true,
      title: state.title,
      positionSeconds: state.positionSeconds,
      isPlaying: state.isPlaying,
    });
  };

  const detail = lessonDetailOverride ?? detailQuery.data ?? null;
  useStudySessionTracker({ lessonId: lessonId ?? null, enabled: Boolean(accountId && detail) });
  const readingPreference = preferencesQuery.data?.readingTheme ?? 'system';
  // 'system' follows the actually resolved app mode. Reading the raw preference here made a
  // dark system fall back to a light reader surface with dark chrome tokens mixed in.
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
        onSuccess: () => setStartedLocally(true),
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

  const contentReveal = useContentRevealMotion({ active: Boolean(detail) });

  if (!lessonDetailOverride && !courseId && !effectiveCourseId && resolveError) {
    return (
      <Screen testID="lesson-resolve-error">
        <Header title="Ders" showBack onBack={() => router.back()} />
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

  if (!lessonDetailOverride && (!courseId && !effectiveCourseId || detailQuery.isLoading)) {
    if (loadTimedOut) {
      return (
        <Screen testID="lesson-load-timeout">
          <Header title="Ders" showBack onBack={() => router.back()} />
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
        <Header title="Ders Yükleniyor" showBack onBack={() => router.back()} />
        <LessonReaderSkeleton />
      </Screen>
    );
  }

  if ((detailQuery.error as { code?: string } | null | undefined)?.code === 'NOT_FOUND') {
    return (
      <Screen testID="lesson-not-found-state">
        <Header title="Ders" showBack onBack={() => router.back()} />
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
  const isInProgress = startedLocally || detail.progress?.status === 'in_progress';
  const isCompactPhone = metrics.width < 360;
  const isCompactFooter = metrics.width < 430;
  const minTarget = getMinTouchTarget();
  const footerButtonHeight = Math.max(44, minTarget);
  const hasNote = Boolean(note && note.body.trim().length > 0);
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
      const neutralText = colors.text.secondary;
      const brandSoftBg = colors.brand?.soft ?? colors.accent.subtle;
      const brandPrimary = colors.brand.primary;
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
          onBack={() => router.back()}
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

        <Card testID="lesson-intro-card" elevated>
          <View style={styles.badgeRow}>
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

          <Text variant="caption" tone="secondary">{detail.module.name}</Text>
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
        </Card>

        <View style={styles.actionToolbar}>
          <Pressable
            testID="lesson-bookmark-toggle"
            accessibilityRole="button"
            accessibilityLabel={bookmarked ? 'Kaydedildi' : 'Kaydet'}
            accessibilityState={{ selected: bookmarked, disabled: bookmarkBusy }}
            onPress={() => void toggleBookmark()}
            disabled={bookmarkBusy}
            style={({ pressed }) => [
              styles.toolbarItem,
              isCompactPhone && styles.toolbarItemCompact,
              {
                backgroundColor: bookmarked ? colors.accent.subtle : surfaceBg,
                borderColor: bookmarked ? colors.accent.primary : colors.border.subtle,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Icon
              name={bookmarked ? 'bookmark' : 'bookmark-outline'}
              size={20}
              color={bookmarked ? colors.accent.primary : neutralText}
            />
            <Text
              variant="caption"
              numberOfLines={1}
              style={{ color: bookmarked ? colors.accent.primary : neutralText }}
            >
              {bookmarked ? 'Kaydedildi' : 'Kaydet'}
            </Text>
          </Pressable>
          <Pressable
            testID="lesson-highlights-toggle"
            accessibilityRole="button"
            accessibilityLabel={highlights.length > 0 ? `Vurgular (${highlights.length})` : 'Vurgular'}
            accessibilityState={{ selected: highlights.length > 0 }}
            onPress={() => setHighlightsOpen(true)}
            style={({ pressed }) => [
              styles.toolbarItem,
              isCompactPhone && styles.toolbarItemCompact,
              {
                backgroundColor: highlights.length > 0 ? brandSoftBg : surfaceBg,
                borderColor: highlights.length > 0 ? brandPrimary : colors.border.subtle,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Icon
              name={highlights.length > 0 ? 'color-fill' : 'color-fill-outline'}
              size={20}
              color={highlights.length > 0 ? brandPrimary : neutralText}
            />
            <Text
              variant="caption"
              numberOfLines={1}
              style={{ color: highlights.length > 0 ? brandPrimary : neutralText }}
            >
              {highlights.length > 0 ? `Vurgu (${highlights.length})` : 'Vurgular'}
            </Text>
          </Pressable>
          <Pressable
            testID="lesson-notes-toggle"
            accessibilityRole="button"
            accessibilityLabel={hasNote ? 'Notlar (kayıtlı)' : 'Notlar'}
            accessibilityState={{ selected: hasNote }}
            onPress={() => { setNoteStatus(null); setNotesOpen(true); }}
            style={({ pressed }) => [
              styles.toolbarItem,
              isCompactPhone && styles.toolbarItemCompact,
              {
                backgroundColor: hasNote ? brandSoftBg : surfaceBg,
                borderColor: hasNote ? brandPrimary : colors.border.subtle,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Icon
              name={hasNote ? 'create' : 'create-outline'}
              size={20}
              color={hasNote ? brandPrimary : neutralText}
            />
            <Text
              variant="caption"
              numberOfLines={1}
              style={{ color: hasNote ? brandPrimary : neutralText }}
            >
              Notlar
            </Text>
          </Pressable>
          <Pressable
            testID="lesson-report-toggle"
            accessibilityRole="button"
            accessibilityLabel="Bildir"
            onPress={() => { setReportStatus(null); setReportOpen(true); }}
            style={({ pressed }) => [
              styles.toolbarItem,
              isCompactPhone && styles.toolbarItemCompact,
              {
                backgroundColor: surfaceBg,
                borderColor: colors.border.subtle,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Icon name="flag-outline" size={20} color={neutralText} />
            <Text variant="caption" numberOfLines={1} style={{ color: neutralText }}>
              Bildir
            </Text>
          </Pressable>
        </View>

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
                  onLongPress={() => void saveHighlight(block)}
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
            paddingBottom: footerBottomPad,
            paddingHorizontal: metrics.gutter,
          },
        ]}
      >
        <View style={[styles.bottomBarInner, { maxWidth: metrics.readingMaxWidth }]}>
          <Button
            testID="lesson-prev-btn"
            label="Önceki"
            variant="secondary"
            size="md"
            leadingIcon={isCompactFooter ? undefined : 'chevron-back'}
            disabled={!detail.previousLesson}
            onPress={() => {
              if (detail.previousLesson) navigateToLesson(detail.previousLesson.id);
            }}
            style={styles.footerSideBtn}
          />
          {detail.lesson.completionRule === 'view' && isCompleted ? (
            <Pressable
              testID="lesson-complete-or-quiz-btn"
              disabled
              accessibilityRole="button"
              accessibilityLabel={primaryLabel}
              accessibilityState={{ disabled: true }}
              style={[
                styles.completedPill,
                {
                  minHeight: footerButtonHeight,
                  backgroundColor: successBg,
                  borderColor: successFg,
                },
              ]}
            >
              {isCompactFooter ? null : <Icon name="checkmark-circle" size={18} color={successFg} />}
              <Text variant="button" numberOfLines={1} style={{ color: successFg }}>
                {primaryLabel}
              </Text>
            </Pressable>
          ) : (
            <Button
              testID="lesson-complete-or-quiz-btn"
              label={primaryLabel}
              size="md"
              leadingIcon={isCompactFooter ? undefined : detail.lesson.completionRule === 'quiz_pass' ? 'clipboard-outline' : 'checkmark-outline'}
              loading={completeLessonMutation.isPending}
              disabled={false}
              onPress={handleCompleteOrQuiz}
              style={styles.footerPrimaryBtn}
            />
          )}
          <Button
            testID="lesson-next-btn"
            label="Sonraki"
            variant="secondary"
            size="md"
            trailingIcon={isCompactFooter ? undefined : 'chevron-forward'}
            disabled={!detail.nextLesson}
            onPress={() => {
              if (detail.nextLesson) navigateToLesson(detail.nextLesson.id);
            }}
            style={styles.footerSideBtn}
          />
        </View>
      </View>


      <BottomSheet visible={highlightsOpen} title="Vurgularım" onClose={() => setHighlightsOpen(false)}>
        <View style={{ gap: SPACING.sm }}>
          <Text variant="caption" tone="secondary">Bir içerik bloğuna uzun basarak vurgu ekleyebilirsiniz.</Text>
          {highlights.length === 0 ? <Text variant="body" tone="secondary">Bu derste vurgu yok.</Text> : highlights.map((highlight) => (
            <Card key={highlight.id}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm }}>
                <Text variant="body" tone="secondary" style={styles.flex1}>{highlight.snippet}</Text>
                <Button label="Sil" variant="ghost" size="md" onPress={() => void removeHighlight(highlight)} />
              </View>
            </Card>
          ))}
        </View>
      </BottomSheet>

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

      <BottomSheet visible={notesOpen} title="Ders Notlarım" onClose={() => setNotesOpen(false)}>
        <View style={{ gap: SPACING.sm }}>
          <Text variant="caption" tone="secondary">Bu not yalnızca size görünür ve dersle ilişkilendirilir.</Text>
          <TextField
            label="Not"
            value={noteBody}
            onChangeText={setNoteBody}
            multiline
            numberOfLines={6}
            maxLength={4000}
            placeholder="Bu dersle ilgili notunuzu yazın…"
          />
          {noteStatus ? <Text variant="caption" tone={noteStatus.includes('kaydedildi') || noteStatus.includes('silindi') ? 'success' : 'danger'}>{noteStatus}</Text> : null}
          <Button label="Notu Kaydet" variant="primary" size="lg" fullWidth loading={noteBusy} disabled={noteBusy || !noteBody.trim()} onPress={() => void saveNote()} />
          {note ? <Button label="Notu Sil" variant="ghost" size="md" fullWidth loading={noteBusy} onPress={() => setDeleteNoteOpen(true)} /> : null}
        </View>
      </BottomSheet>

      <Dialog
        visible={deleteNoteOpen}
        title="Notu sil"
        message="Bu ders notu kalıcı olarak silinecek. Emin misiniz?"
        confirmLabel="Notu Sil"
        cancelLabel="Vazgeç"
        onConfirm={() => { setDeleteNoteOpen(false); void removeNote(); }}
        onCancel={() => setDeleteNoteOpen(false)}
      />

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
            fullWidth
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
    </Animated.View>
      );
    }}
    </LessonThemeSurface>
  );
}

/**
 * Scopes the reading palette to the reader surface. The render prop is evaluated
 * inside the nested ThemeProvider, so inline chrome colors and child primitives
 * resolve from the same reading theme (global dark / reading light / sepia).
 */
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
  actionToolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  toolbarItem: {
    flexGrow: 1,
    flexBasis: '22%',
    minWidth: 0,
    minHeight: 54,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.control,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.xs,
    paddingVertical: SPACING.sm,
  },
  toolbarItemCompact: {
    flexBasis: '46%',
  },
  flex1: {
    flex: 1,
    minWidth: 0,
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
  footerSideBtn: {
    flexShrink: 0,
  },
  footerPrimaryBtn: {
    flex: 1,
    minWidth: 0,
  },
  completedPill: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.control,
    borderWidth: BORDER_WIDTH.thin,
  },
});
