import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UserId } from '@/contracts/models';
import type { LocalLearningHttpPort } from '@/features/learning/data/localLearningHttpRepository';
import { sanitizeLessonBlocks } from '@/features/learning/domain/lessonContent';
import { useReadingScale } from '@/features/learning/hooks/useReadingScale';
import { LessonBlockRenderer, omitLeadingHeadingRepeatingTitle } from '@/features/learning/ui/LessonBlockRenderer';
import { ReadingScaleControl } from '@/features/learning/ui/ReadingScaleControl';
import { Badge, BottomSheet, Button, Card, Chip, ErrorState, Header, ReadingScaleProvider, Screen, Skeleton, Text, TextField } from '@/design-system/primitives';
import { createUiOperationId } from '@/features/discovery/ui/catalogUiHelpers';
import { SPACING } from '@/design-system/tokens';
import { useTabBarInset } from '@/design-system/navigation';
import { useTheme } from '@/providers/ThemeProvider';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { CONTENT_REPORT_CATEGORIES, type ContentReportCategory } from '@/features/learning/data/localContentReportHttpRepository';

/** Root-level quiz meta contract as served by the local lesson payload; answer keys stay server-side. */
export interface LocalLessonQuizMeta {
  readonly id: string;
  readonly title: string;
  readonly passPercent: number | null;
}

const LOCAL_QUIZ_ID_PATTERN = /^[A-Za-z0-9_-]{1,150}$/;

/**
 * Feature-detects the optional `quiz` field without assuming the backend parser has shipped it yet.
 * A malformed value is ignored so written lessons without quiz meta keep their current behavior.
 */
export function parseLocalLessonQuizMeta(value: unknown): LocalLessonQuizMeta | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || !LOCAL_QUIZ_ID_PATTERN.test(record.id)) return null;
  if (record.title !== undefined && typeof record.title !== 'string') return null;
  if (record.passPercent !== undefined && record.passPercent !== null &&
    (typeof record.passPercent !== 'number' || !Number.isFinite(record.passPercent))) return null;
  return {
    id: record.id,
    title: typeof record.title === 'string' && record.title.length > 0 ? record.title : 'Değerlendirme Sınavı',
    passPercent: typeof record.passPercent === 'number' ? record.passPercent : null,
  };
}

export function LocalWrittenLessonScreen({ localLearning, accountId, courseId, lessonId }: { localLearning: LocalLearningHttpPort; accountId: UserId | null; courseId: string; lessonId: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { colors } = useTheme();
  const { tabBarHeight, safeBottomInset } = useTabBarInset();
  const services = useOptionalAppServices();
  const { scale: readingScale, setScale: setReadingScale } = useReadingScale(accountId);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportCategory, setReportCategory] = useState<ContentReportCategory>('typo');
  const [reportMessage, setReportMessage] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportStatus, setReportStatus] = useState<string | null>(null);
  const enabled = Boolean(accountId && courseId && lessonId);
  const lesson = useQuery({ queryKey: ['account', accountId, 'local', 'lesson', courseId, lessonId], enabled, queryFn: async () => { const r = await localLearning.getLesson({ courseId, lessonId }); if (!r.ok) throw r.error; return r.data; } });
  const progress = useQuery({ queryKey: ['account', accountId, 'local', 'progress', courseId], enabled, queryFn: async () => { const r = await localLearning.getCourseProgress(courseId); if (!r.ok) throw r.error; return r.data; } });
  const current = progress.data?.items.find((item) => item.lessonId === lessonId);
  const nextLesson = lesson.data?.nextLesson ?? null;
  const previousLesson = lesson.data?.previousLesson ?? null;
  const save = useMutation({
    mutationFn: async (variables: { continueToNext: boolean }) => {
      const r = await localLearning.saveLessonProgress({ courseId, lessonId, operationId: createUiOperationId('local-lesson-complete'), completedPercent: 100, completed: true, expectedRevision: current?.revision ?? 0 });
      if (!r.ok) throw r.error;
      return { data: r.data, continueToNext: variables.continueToNext };
    },
    onSuccess: async ({ continueToNext }) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['account', accountId, 'local', 'progress', courseId] }),
        client.invalidateQueries({ queryKey: ['account', accountId, 'local', 'enrollments'] }),
      ]);
      if (continueToNext && nextLesson) {
        router.replace({ pathname: '/lesson/[id]', params: { id: nextLesson.id, courseId } });
      }
    },
  });
  const goToLesson = (targetLessonId: string) => {
    router.replace({ pathname: '/lesson/[id]', params: { id: targetLessonId, courseId } });
  };
  const submitReport = async () => {
    const reportRepo = services?.contentReports;
    if (!reportRepo || reportBusy) return;
    setReportBusy(true);
    setReportStatus(null);
    try {
      const result = await reportRepo.submit({
        category: reportCategory,
        message: reportMessage,
        courseId,
        lessonId,
      });
      if (!result.ok) {
        setReportStatus(result.error.safeMessage);
        return;
      }
      setReportMessage('');
      setReportStatus('Bildiriminiz alındı. Teşekkürler.');
    } finally {
      setReportBusy(false);
    }
  };
  const page = (children: React.ReactNode) => <Screen scroll maxWidth="reading" tabBarHeight={tabBarHeight} safeBottomInset={safeBottomInset}><Header title="Ders" showBack />{children}</Screen>;
  if (!accountId) return page(<ErrorState message="Bu dersi açmak için öğrenci oturumu gerekli." />);
  if (!lesson.data && lesson.isLoading) return page(<Skeleton height={80} />);
  if (!lesson.data) return page(<ErrorState message={(lesson.error as { safeMessage?: string } | null)?.safeMessage ?? 'Ders açılamadı.'} onRetry={() => void lesson.refetch()} />);
  const blocks = sanitizeLessonBlocks(lesson.data.blocks.map((block) => ({ id: block.id, lessonId: lesson.data!.lesson.id, type: block.type, position: block.position, payload: block.fields })));
  const quiz = parseLocalLessonQuizMeta((lesson.data as unknown as { quiz?: unknown }).quiz);
  const openQuiz = () => {
    if (!quiz) return;
    router.push({ pathname: '/quiz/[id]', params: { id: quiz.id, courseId, lessonId } });
  };
  return <Screen scroll maxWidth="reading" tabBarHeight={tabBarHeight} safeBottomInset={safeBottomInset}><Header title={lesson.data.lesson.title} showBack /><View style={{ gap: SPACING.lg, paddingBottom: SPACING.xxl }}>
    <Text variant="body">{lesson.data.course.title} · {lesson.data.module.title}</Text>
    {lesson.data.lesson.objective ? <Text variant="body">{lesson.data.lesson.objective}</Text> : null}
    <ReadingScaleControl scale={readingScale} onChange={setReadingScale} testID="lesson-reading-size" />
    <ReadingScaleProvider scale={readingScale}>
      <View style={{ gap: SPACING.lg }}>
        {omitLeadingHeadingRepeatingTitle(blocks, lesson.data.lesson.title).map((block) => (
          <LessonBlockRenderer
            key={block.id}
            block={block}
            onOpenQuiz={(quizId) => router.push({ pathname: '/quiz/[id]', params: { id: quizId, courseId, lessonId } })}
          />
        ))}
      </View>
    </ReadingScaleProvider>
    {quiz ? (
      <Card testID="local-lesson-quiz-card" style={{ borderColor: colors.accent.primary }}>
        <View style={{ gap: SPACING.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm }}>
            <Text variant="cardTitle">{quiz.title}</Text>
            {current?.completed ? <Badge label="Tamamlandı" tone="success" icon="checkmark-circle" /> : null}
          </View>
          <Text variant="caption" tone="secondary">
            {quiz.passPercent !== null ? `Geçme notu: %${quiz.passPercent}. Bu ders sınavı geçince tamamlanır.` : 'Bu ders sınavı geçince tamamlanır.'}
          </Text>
          <Button label="Sınava Geç" size="md" fullWidth leadingIcon="help-circle-outline" onPress={openQuiz} accessibilityHint="Ders değerlendirme sınavını açar" testID="local-lesson-quiz-cta" />
        </View>
      </Card>
    ) : null}
    {progress.isError ? <ErrorState message={(progress.error as { safeMessage?: string }).safeMessage ?? 'İlerleme okunamadı.'} onRetry={() => void progress.refetch()} /> : null}
    {save.error ? <ErrorState message={(save.error as { safeMessage?: string }).safeMessage ?? 'Tamamlama kaydedilemedi. Yeniden deneyin.'} /> : null}
    <View style={styles.navRow}>
      <Button
        label="Önceki Ders"
        variant="secondary"
        size="md"
        style={styles.flex1}
        disabled={!previousLesson}
        onPress={() => {
          if (previousLesson) goToLesson(previousLesson.id);
        }}
        testID="local-lesson-prev"
      />
      <Button
        label="Sonraki Ders"
        variant="secondary"
        size="md"
        style={styles.flex1}
        disabled={!nextLesson}
        onPress={() => {
          if (nextLesson) goToLesson(nextLesson.id);
        }}
        testID="local-lesson-next"
      />
    </View>
    {quiz ? null : (
      <View style={styles.completionStack}>
        {nextLesson ? (
          <Button
            label={current?.completed ? 'Tamamlandı · Sonraki Ders' : 'Tamamla ve Devam Et'}
            size="lg"
            fullWidth
            disabled={Boolean(current?.completed) || progress.isLoading || progress.isError}
            loading={save.isPending && save.variables?.continueToNext === true}
            onPress={() => save.mutate({ continueToNext: true })}
            testID="local-lesson-complete-continue"
          />
        ) : null}
        <Button
          label={current?.completed ? 'Ders tamamlandı' : 'Dersi tamamla'}
          variant={nextLesson ? 'secondary' : 'primary'}
          size="lg"
          fullWidth
          disabled={Boolean(current?.completed) || progress.isLoading || progress.isError}
          loading={save.isPending && save.variables?.continueToNext !== true}
          onPress={() => save.mutate({ continueToNext: false })}
          testID="local-lesson-complete"
        />
      </View>
    )}
    <Button
      label="İçerik hatası bildir"
      variant="ghost"
      size="md"
      leadingIcon="flag-outline"
      onPress={() => {
        setReportStatus(null);
        setReportOpen(true);
      }}
      testID="local-lesson-report"
    />
  </View>
  <BottomSheet visible={reportOpen} title="İçerik Hatası Bildir" onClose={() => setReportOpen(false)}>
    <View style={{ gap: SPACING.sm }}>
      <Text variant="caption" tone="secondary">
        Bildiriminiz bu ders ve içerik sürümüyle ilişkilendirilir.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs }}>
        {CONTENT_REPORT_CATEGORIES.map((category) => (
          <Chip
            key={category}
            label={{
              wrong_info: 'Yanlış bilgi',
              typo: 'Yazım hatası',
              video: 'Video',
              code: 'Kod örneği',
              quiz: 'Sınav sorusu',
              media: 'Görsel/materyal',
              other: 'Diğer',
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
        disabled={reportBusy || reportMessage.trim().length < 5}
        onPress={() => void submitReport()}
        testID="local-lesson-report-submit"
      />
    </View>
  </BottomSheet>
  </Screen>;
}

const styles = StyleSheet.create({
  navRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  completionStack: {
    gap: SPACING.sm,
  },
  flex1: {
    flex: 1,
  },
});
