import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { getLanguage, localeTag } from '@/localization/languageStore';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Result } from '@/contracts/errors';
import type { CourseDifficulty, UserRole } from '@/contracts/models';
import type {
  StudioLesson,
  StudioVersion,
} from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { LessonBlocksEditor } from '@/features/studio/ui/LessonBlocksEditor';
import { QuizBuilder } from '@/features/studio/ui/QuizBuilder';
import { StudioCourseReviewPreview } from './StudioCourseReviewPreview';
import { StudioCoverField } from './StudioCoverField';
import { useWindowSizeClass } from '@/design-system/layout';
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  Dialog,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  ListRow,
  SafeKeyboardContainer,
  Screen,
  Segment,
  Skeleton,
  Switch,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import {
  getCourseReviewStatus,
  STUDIO_MULTILINE_WRAPPER,
  StudioCourseStatus,
  StudioHorizontalTabs,
  StudioSectionHeader,
  StudioStatusBanner,
  StudioSubCard,
  type StudioHorizontalTabOption,
} from '@/features/studio/ui/StudioPrimitives';

interface LessonDraft {
  title: string;
  body: string;
  youtubeUrl: string;
  blocksVersion?: number;
  originalYoutubeUrl: string;
}

type EditorSection = 'all' | 'general' | 'curriculum' | 'final' | 'versions';

const EDITOR_SECTIONS: readonly StudioHorizontalTabOption<EditorSection>[] = [
  { value: 'all', label: 'Tümü', icon: 'apps-outline', testID: 'studio-editor-tab-all' },
  { value: 'general', label: 'Genel', icon: 'settings-outline', testID: 'studio-editor-tab-general' },
  { value: 'curriculum', label: 'Müfredat', icon: 'book-outline', testID: 'studio-editor-tab-curriculum' },
  { value: 'final', label: 'Final', icon: 'ribbon-outline', testID: 'studio-editor-tab-final' },
  { value: 'versions', label: 'Sürümler', icon: 'time-outline', testID: 'studio-editor-tab-versions' },
];

const COURSE_DIFFICULTIES = [
  { value: 'beginner', label: 'Başlangıç' },
  { value: 'intermediate', label: 'Orta' },
  { value: 'advanced', label: 'İleri' },
] as const;

function parseCourseMetadataLines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function StudioCourseScreen({ courseId, role = 'user' }: { courseId: string; role?: UserRole }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const services = useOptionalAppServices();
  const { session } = useAuthGate();
  const accountId = session?.user.id ?? null;
  const { isMediumOrLarger, isNarrow } = useWindowSizeClass();
  const repo: StudioAdminRepository | null = services?.studio ?? null;

  const detail = useQuery({
    queryKey: ['studio', 'local', courseId, accountId],
    enabled: Boolean(repo && courseId),
    queryFn: async () => {
      const result = await repo!.getCourse(courseId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const [section, setSection] = useState<EditorSection>('all');
  const [courseTitle, setCourseTitle] = useState('');
  const [courseSubtitle, setCourseSubtitle] = useState('');
  const [courseDescription, setCourseDescription] = useState('');
  const [courseCoverKey, setCourseCoverKey] = useState<string | null>(null);
  const [difficulty, setDifficulty] = useState<CourseDifficulty>('beginner');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [categoryPickerVisible, setCategoryPickerVisible] = useState(false);
  const [outcomes, setOutcomes] = useState('');
  const [prerequisites, setPrerequisites] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [policyRequiresProjects, setPolicyRequiresProjects] = useState(false);
  const [policyRequiresFinal, setPolicyRequiresFinal] = useState(false);
  const [policyMinQuiz, setPolicyMinQuiz] = useState('70');
  const [policyMinQuizError, setPolicyMinQuizError] = useState<string | null>(null);
  const [moduleName, setModuleName] = useState('');
  const [newLessonTitles, setNewLessonTitles] = useState<Record<string, string>>({});
  const [lessonDrafts, setLessonDrafts] = useState<Record<string, LessonDraft>>({});
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [blocksEditorLessonId, setBlocksEditorLessonId] = useState<string | null>(null);
  const [materialDrafts, setMaterialDrafts] = useState<Record<string, { title: string; url: string }>>({});
  const [busy, setBusy] = useState(false);
  const showCourseSkeleton = useDelayedLoading(detail.isLoading);
  const [message, setMessage] = useState<string | null>(null);
  const [messageTone, setMessageTone] = useState<'info' | 'success' | 'danger'>('info');

  const [reviewConfirmVisible, setReviewConfirmVisible] = useState(false);
  const [archiveConfirmVisible, setArchiveConfirmVisible] = useState(false);
  const [leaveConfirmVisible, setLeaveConfirmVisible] = useState(false);
  const [deleteMaterialTarget, setDeleteMaterialTarget] = useState<{
    lessonId: string;
    materialId: string;
    title: string;
  } | null>(null);
  const [restoreVersionTarget, setRestoreVersionTarget] = useState<StudioVersion | null>(null);
  const initializedCourseIdRef = useRef<string | null>(null);
  const [initializedCourseId, setInitializedCourseId] = useState<string | null>(null);
  const operationLock = useRef(false);
  const listCategories = repo?.listCategories?.bind(repo);

  const categoriesQuery = useQuery({
    queryKey: ['account', accountId, 'studio', 'categories'],
    enabled: Boolean(listCategories),
    queryFn: async () => {
      if (!listCategories) return [];
      const result = await listCategories();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const statsQuery = useQuery({
    queryKey: ['account', accountId, 'studio', 'course-statistics', courseId],
    enabled: Boolean(repo && courseId && repo.getCourseStats),
    staleTime: 60_000,
    queryFn: async () => {
      const result = await repo!.getCourseStats!(courseId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const versionsQuery = useQuery<readonly StudioVersion[], Error>({
    queryKey: ['account', accountId, 'studio', 'versions', courseId],
    enabled: Boolean(repo && courseId),
    queryFn: async () => {
      const result = await repo!.listVersions(courseId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  useEffect(() => {
    if (!detail.data) return;
    if (initializedCourseIdRef.current !== detail.data.course.id) {
      initializedCourseIdRef.current = detail.data.course.id;
      setCourseTitle(detail.data.course.title);
      setCourseSubtitle(detail.data.course.subtitle ?? '');
      setCourseDescription(detail.data.course.description ?? '');
      setCourseCoverKey(detail.data.course.coverKey ?? null);
      setDifficulty(detail.data.course.difficulty ?? 'beginner');
      setCategoryId(detail.data.course.categoryId ?? null);
      setOutcomes(detail.data.outcomes?.join('\n') ?? '');
      setPrerequisites(detail.data.prerequisites?.join('\n') ?? '');
      setPolicyRequiresProjects(detail.data.policy.requiresProjects);
      setPolicyRequiresFinal(detail.data.policy.requiresFinal);
      setPolicyMinQuiz(String(detail.data.policy.minQuizPercent));
      setInitializedCourseId(detail.data.course.id);
    }
  }, [detail.data]);

  const run = async (operation: () => Promise<Result<unknown>>, success: string) => {
    if (operationLock.current) return;
    operationLock.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const result = await operation();
      if (!result.ok) {
        setMessage(result.error.safeMessage);
        setMessageTone('danger');
        return;
      }
      setMessage(success);
      setMessageTone('success');
      await queryClient.invalidateQueries();
    } finally {
      operationLock.current = false;
      setBusy(false);
    }
  };

  if (!repo) {
    return (
      <Screen contentStyle={styles.container}>
        <Header title="İçerik Stüdyosu" showBack onBack={() => safeBack(router, '/studio')} />
        <ErrorState
          title="Editör kullanılamıyor"
          message="Stüdyo bağlantısı hazır değil. Sayfayı yenileyip tekrar deneyin."
        />
      </Screen>
    );
  }

  if (showCourseSkeleton) {
    return (
      <Screen scroll contentStyle={styles.container} testID="studio-course-loading-skeleton">
        <Header title="İçerik Stüdyosu" showBack onBack={() => safeBack(router, '/studio')} />
        <Card style={styles.card}>
          <Skeleton height={24} width="60%" />
          <Skeleton height={52} />
          <Skeleton height={52} />
          <Skeleton height={160} />
          <Skeleton height={52} />
        </Card>
        <Card style={styles.card}>
          <Skeleton height={24} width="50%" />
          <Skeleton height={44} />
          <Skeleton height={44} />
        </Card>
      </Screen>
    );
  }

  if (detail.isError || !detail.data) {
    return (
      <Screen contentStyle={styles.container}>
        <Header title="İçerik Stüdyosu" showBack onBack={() => safeBack(router, '/studio')} />
        <ErrorState
          message={(detail.error as { safeMessage?: string } | null)?.safeMessage ?? 'Kurs açılamadı.'}
          onRetry={() => void detail.refetch()}
        />
      </Screen>
    );
  }

  const course = detail.data.course;
  const reviewStatus = getCourseReviewStatus(course);
  if (reviewStatus === 'submitted' || reviewStatus === 'approved') {
    return <StudioCourseReviewPreview detail={detail.data} repo={repo} accountId={accountId} onBack={() => safeBack(router, '/studio')} />;
  }
  const allLessons = detail.data.modules.flatMap((module) => module.lessons);
  const activeLesson = allLessons.find((lesson) => lesson.id === activeLessonId) ?? null;
  const submitForReview = repo.submitCourseForReview?.bind(repo);
  const canSubmitForReview = (role === 'instructor' || role === 'admin') && submitForReview &&
    (reviewStatus === 'draft' || reviewStatus === 'changes_requested');
  const archiveRevision = course.reviewRevision;
  const reviewCourse = repo.reviewCourse?.bind(repo);
  const canArchive = role === 'admin' && course.published && reviewStatus === 'published' &&
    archiveRevision != null && reviewCourse;
  const outcomeLines = parseCourseMetadataLines(outcomes);
  const prerequisiteLines = parseCourseMetadataLines(prerequisites);
  const hasUnsavedChanges = initializedCourseId === course.id && (
    courseTitle.trim() !== course.title || courseSubtitle.trim() !== (course.subtitle ?? '') ||
    courseDescription.trim() !== (course.description ?? '') ||
    courseCoverKey !== (course.coverKey ?? null) ||
    difficulty !== (course.difficulty ?? 'beginner') || categoryId !== (course.categoryId ?? null) ||
    outcomeLines.join('\n') !== (detail.data.outcomes?.join('\n') ?? '') ||
    prerequisiteLines.join('\n') !== (detail.data.prerequisites?.join('\n') ?? '') ||
    policyRequiresProjects !== detail.data.policy.requiresProjects ||
    policyRequiresFinal !== detail.data.policy.requiresFinal ||
    !/^\d+$/.test(policyMinQuiz.trim()) || Number(policyMinQuiz.trim()) !== detail.data.policy.minQuizPercent ||
    allLessons.some((lesson) => {
      const draft = lessonDrafts[lesson.id];
      return draft && (draft.title !== lesson.title || draft.body !== lesson.body ||
        draft.youtubeUrl.trim() !== (lesson.youtubeUrl ?? ''));
    })
  );

  const showGeneral = section === 'all' || section === 'general';
  const showFinal = section === 'all' || section === 'final';
  const showCurriculum = section === 'all' || section === 'curriculum';
  const showVersions = section === 'all' || section === 'versions';

  const updateLessonDraft = (lesson: StudioLesson, patch: Partial<LessonDraft>) => {
    setLessonDrafts((previous) => {
      const base = previous[lesson.id] ?? {
        title: lesson.title,
        body: lesson.body,
        youtubeUrl: lesson.youtubeUrl ?? '',
        originalYoutubeUrl: lesson.youtubeUrl ?? '',
        blocksVersion: lesson.blocksVersion,
      };
      return {
        ...previous,
        [lesson.id]: { ...base, ...patch },
      };
    });
  };

  const selectQuizLesson = (lesson: StudioLesson) => {
    setActiveLessonId(lesson.id);
  };

  const handleSaveCourse = () => {
    if (!courseTitle.trim()) {
      setTitleError('Kurs başlığı boş bırakılamaz.');
      return;
    }
    setTitleError(null);
    void run(
      () =>
        repo.updateCourse({
          courseId,
          title: courseTitle.trim(),
          subtitle: courseSubtitle.trim(),
          description: courseDescription.trim(),
          difficulty,
          categoryId,
          outcomes: outcomeLines,
          prerequisites: prerequisiteLines,
          coverKey: courseCoverKey,
        }),
      'Kurs bilgileri kaydedildi.',
    );
  };

  const handleSavePolicy = () => {
    const value = policyMinQuiz.trim();
    const minQuizPercent = Number(value);
    if (!/^\d+$/.test(value) || !Number.isInteger(minQuizPercent) || minQuizPercent > 100) {
      setPolicyMinQuizError('0 ile 100 arasında bir tam sayı girin.');
      return;
    }
    setPolicyMinQuizError(null);
    void run(
      () => repo!.updateCoursePolicy({
        courseId,
        requiresProjects: policyRequiresProjects,
        requiresFinal: policyRequiresFinal,
        minQuizPercent,
      }),
      'Tamamlanma politikası kaydedildi.',
    );
  };

  return (
    <SafeKeyboardContainer>
      <Screen scroll contentStyle={styles.container} testID="studio-course-editor">
      <Header title={course.title} showBack onBack={() => {
        if (hasUnsavedChanges) setLeaveConfirmVisible(true);
        else safeBack(router, '/studio');
      }} />

      <View style={styles.metaStrip}>
        <StudioCourseStatus course={course} />
        <Text variant="caption" tone="secondary" tabular>
          /{course.slug} · v{course.contentVersion} · {detail.data.modules.length} modül · {allLessons.length} ders
        </Text>
        {course.published && (role === 'admin' || role === 'instructor') ? (
          <Button label="Yayın Revizyonu" variant="secondary" size="md"
            accessibilityLabel={`${course.title} yayın revizyonu`}
            onPress={() => router.push({ pathname: '/studio/[courseId]/revision', params: { courseId } } as never)} />
        ) : null}
      </View>
      {course.reviewNote ? <StudioStatusBanner message={course.reviewNote} /> : null}
      {hasUnsavedChanges ? <StudioStatusBanner message="Kaydedilmemiş değişiklikleriniz var. İncelemeye göndermeden önce kaydedin." tone="info" /> : null}

      {statsQuery.data ? (
        <Card style={styles.card} testID="studio-course-stats">
          <StudioSectionHeader title="Katılım ve Tamamlama" />
          <View style={styles.metaStrip}>
            <Text variant="caption" tone="secondary">Kayıt: {statsQuery.data.enrollments}</Text>
            <Text variant="caption" tone="secondary">Tamamlayan: {statsQuery.data.completedEnrollments}</Text>
            <Text variant="caption" tone="secondary">Ortalama ilerleme: %{statsQuery.data.avgProgressPercent}</Text>
            <Text variant="caption" tone="secondary">Quiz denemesi: {statsQuery.data.quizAttempts}</Text>
          </View>
        </Card>
      ) : statsQuery.isError ? (
        <Text variant="caption" tone="muted">Katılım istatistikleri yüklenemedi.</Text>
      ) : null}

      <StudioHorizontalTabs
        options={EDITOR_SECTIONS}
        value={section}
        onChange={setSection}
        accessibilityLabel="Kurs editörü bölümleri"
        testID="studio-editor-tabs"
      />

      {message ? <StudioStatusBanner message={message} tone={messageTone} /> : null}

      {showGeneral ? (
        <>
          <Card style={styles.card}>
            <StudioCoverField
              courseId={courseId}
              coverKey={courseCoverKey}
              savedCoverKey={course.coverKey ?? null}
              disabled={busy}
              onUploaded={setCourseCoverKey}
            />
          </Card>
          <Card style={styles.card} testID="studio-course-general">
            <StudioSectionHeader
              title="Kurs Bilgileri"
              subtitle="Katalogda görünen başlık, özet ve açıklama alanları"
            />
            <TextField
              label="Başlık"
              value={courseTitle}
              onChangeText={(next) => {
                setCourseTitle(next);
                if (titleError && next.trim()) setTitleError(null);
              }}
              error={titleError}
              reserveMessageSpace
            />
            <TextField
              label="Alt Başlık"
              value={courseSubtitle}
              onChangeText={setCourseSubtitle}
              reserveMessageSpace
            />
            <TextField
              label="Açıklama"
              value={courseDescription}
              onChangeText={setCourseDescription}
              multiline
              numberOfLines={9}
              textAlignVertical="top"
              inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.lg}
              testID="studio-course-description"
            />
            <Text variant="label">Seviye</Text>
            <Segment
              options={COURSE_DIFFICULTIES}
              value={difficulty}
              onChange={setDifficulty}
              testID="studio-course-difficulty"
            />
            {listCategories ? (
              <Button
                label={categoriesQuery.data?.find((category) => category.id === categoryId)?.name ?? 'Kategori Seç'}
                accessibilityLabel="Eğitim kategorisini seç"
                variant="secondary"
                size="md"
                leadingIcon="pricetags-outline"
                onPress={() => setCategoryPickerVisible(true)}
              />
            ) : null}
            <TextField
              label="Öğrenme Hedefleri"
              value={outcomes}
              onChangeText={setOutcomes}
              helperText="Her satıra bir öğrenme hedefi yazın."
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
            />
            <TextField
              label="Ön Koşullar"
              value={prerequisites}
              onChangeText={setPrerequisites}
              helperText="Her satıra bir ön koşul yazın."
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
            />
            <View style={[styles.buttonGroup, isMediumOrLarger ? styles.buttonGroupRow : null]}>
              <Button
                label="Değişiklikleri Kaydet"
                variant="primary"
                size="lg"
                loading={busy}
                onPress={handleSaveCourse}
                style={isMediumOrLarger ? styles.flexAction : undefined}
              />
              {canSubmitForReview ? (
                <Button
                  label="İncelemeye Gönder"
                  variant="secondary"
                  size="lg"
                  disabled={busy || hasUnsavedChanges}
                  onPress={() => setReviewConfirmVisible(true)}
                  style={isMediumOrLarger ? styles.flexAction : undefined}
                />
              ) : null}
              {canArchive ? (
                <Button
                  label="Arşivle"
                  variant="secondary"
                  size="lg"
                  disabled={busy || hasUnsavedChanges}
                  onPress={() => setArchiveConfirmVisible(true)}
                  style={isMediumOrLarger ? styles.flexAction : undefined}
                />
              ) : null}
            </View>
          </Card>

          <Card style={styles.card} testID="studio-course-policy">
            <StudioSectionHeader
              title="Tamamlanma Politikası"
              subtitle="Kursu tamamlamak için gereken koşullar"
            />
            <Switch
              label="Mini projeler tamamlanmadan kurs bitmesin"
              value={policyRequiresProjects}
              onValueChange={setPolicyRequiresProjects}
            />
            <Switch
              label="Final değerlendirmesi geçilmeden kurs bitmesin"
              value={policyRequiresFinal}
              onValueChange={setPolicyRequiresFinal}
            />
            <TextField
              label="Minimum sınav yüzdesi"
              value={policyMinQuiz}
              onChangeText={(value) => {
                setPolicyMinQuiz(value);
                if (policyMinQuizError) setPolicyMinQuizError(null);
              }}
              keyboardType="number-pad"
              maxLength={3}
              onSubmitEditing={handleSavePolicy}
              error={policyMinQuizError}
              helperText="0 ile 100 arasında geçme barajı"
            />
            <Button
              label="Politikayı Kaydet"
              variant="secondary"
              size="md"
              loading={busy}
              onPress={handleSavePolicy}
            />
          </Card>
        </>
      ) : null}

      {showFinal ? (
        <QuizBuilder
          key={`final-${courseId}`}
          repo={repo}
          mode="final"
          courseId={courseId}
          initialTitle={`${detail.data.course.title} Final Sınavı`}
          onSaved={() => {
            void queryClient.invalidateQueries({ queryKey: ['studio', 'local', courseId] });
          }}
        />
      ) : null}

      {showCurriculum ? (
        <View style={styles.sectionStack}>
          <Card style={styles.card}>
            <StudioSectionHeader
              title="Müfredat ve Dersler"
              subtitle="Yeni modül ekleyin veya mevcut ders içeriklerini düzenleyin"
              trailing={<Badge label={`${detail.data.modules.length} modül`} tone="neutral" />}
            />
            <TextField label="Modül adı" value={moduleName} onChangeText={setModuleName} />
            <Button
              label="Modül Ekle"
              variant="primary"
              size="md"
              leadingIcon="add-outline"
              disabled={!moduleName.trim()}
              loading={busy}
              onPress={() =>
                void run(async () => {
                  const result = await repo.addModule(courseId, moduleName.trim());
                  if (result.ok) setModuleName('');
                  return result;
                }, 'Modül eklendi.')
              }
            />
          </Card>

          {detail.data.modules.length === 0 ? (
            <EmptyState
              icon="book-outline"
              title="Henüz modül yok"
              description="Yukarıdaki formdan ilk modülü oluşturarak müfredatı kurmaya başlayın."
            />
          ) : null}

          {detail.data.modules.map((module, moduleIndex) => (
            <Card key={module.id} style={styles.card}>
              <StudioSectionHeader
                title={`${module.position}. ${module.name}`}
                trailing={<View style={styles.lessonHeaderActions}>
                  <Badge label={`${module.lessons.length} ders`} tone="neutral" />
                  <Button label="Yukarı" variant="ghost" size="md" disabled={busy || moduleIndex === 0}
                    accessibilityLabel={`${module.name} modülünü yukarı taşı`}
                    onPress={() => void run(() => repo.reorderModules(courseId, detail.data!.modules.map((item, index, all) => {
                      if (index === moduleIndex - 1) return all[moduleIndex]!.id;
                      if (index === moduleIndex) return all[moduleIndex - 1]!.id;
                      return item.id;
                    })), 'Modül sırası kaydedildi.')} />
                  <Button label="Aşağı" variant="ghost" size="md" disabled={busy || moduleIndex === detail.data!.modules.length - 1}
                    accessibilityLabel={`${module.name} modülünü aşağı taşı`}
                    onPress={() => void run(() => repo.reorderModules(courseId, detail.data!.modules.map((item, index, all) => {
                      if (index === moduleIndex) return all[moduleIndex + 1]!.id;
                      if (index === moduleIndex + 1) return all[moduleIndex]!.id;
                      return item.id;
                    })), 'Modül sırası kaydedildi.')} />
                </View>}
              />

              {module.lessons.map((lesson, lessonIndex) => {
                const draft = lessonDrafts[lesson.id] ?? {
                  title: lesson.title,
                  body: lesson.body,
                  youtubeUrl: lesson.youtubeUrl ?? '',
                  originalYoutubeUrl: lesson.youtubeUrl ?? '',
                  blocksVersion: lesson.blocksVersion,
                };
                const isBlocksOpen = blocksEditorLessonId === lesson.id;
                return (
                  <StudioSubCard key={lesson.id} style={styles.lessonCard}>
                    <View style={[styles.lessonHeader, isNarrow ? styles.lessonHeaderCompact : null]}>
                      <Text variant="label" numberOfLines={1} style={styles.flex1}>
                        Ders {lessonIndex + 1} · {lesson.title}
                      </Text>
                      <View style={styles.lessonHeaderActions}>
                        <Button label="↑" variant="ghost" size="md" disabled={busy || lessonIndex === 0}
                          accessibilityLabel={`${lesson.title} dersini yukarı taşı`}
                          onPress={() => void run(() => repo.reorderLessons(module.id, module.lessons.map((item, index, all) => {
                            if (index === lessonIndex - 1) return all[lessonIndex]!.id;
                            if (index === lessonIndex) return all[lessonIndex - 1]!.id;
                            return item.id;
                          })), 'Ders sırası kaydedildi.')} />
                        <Button label="↓" variant="ghost" size="md" disabled={busy || lessonIndex === module.lessons.length - 1}
                          accessibilityLabel={`${lesson.title} dersini aşağı taşı`}
                          onPress={() => void run(() => repo.reorderLessons(module.id, module.lessons.map((item, index, all) => {
                            if (index === lessonIndex) return all[lessonIndex + 1]!.id;
                            if (index === lessonIndex + 1) return all[lessonIndex]!.id;
                            return item.id;
                          })), 'Ders sırası kaydedildi.')} />
                        <Button
                          label={isBlocksOpen ? 'Editörü Kapat' : 'İçerik Editörü'}
                          variant={isBlocksOpen ? 'primary' : 'secondary'}
                          size="md"
                          onPress={() => setBlocksEditorLessonId(isBlocksOpen ? null : lesson.id)}
                          accessibilityLabel={`${lesson.title} ${isBlocksOpen ? 'editörü kapat' : 'içerik editörünü aç'}`}
                          testID={`studio-blocks-open-${lesson.id}`}
                        />
                        <Button
                          label="Sınav"
                          variant={activeLessonId === lesson.id ? 'primary' : 'secondary'}
                          size="md"
                          onPress={() => selectQuizLesson(lesson)}
                          accessibilityLabel={`${lesson.title} sınavı`}
                        />
                      </View>
                    </View>

                    {isBlocksOpen ? <LessonBlocksEditor repo={repo} lessonId={lesson.id} courseId={courseId} /> : null}

                    <Switch
                      label="Önizlemede göster"
                      value={lesson.preview}
                      onValueChange={(value) =>
                        void run(() => repo.setLessonPreview(lesson.id, value), 'Önizleme ayarı kaydedildi.')
                      }
                    />
                    <TextField
                      label="Ders başlığı"
                      value={draft.title}
                      onChangeText={(value) => updateLessonDraft(lesson, { title: value })}
                    />
                    <TextField
                      label="Ders metni"
                      value={draft.body}
                      onChangeText={(value) => updateLessonDraft(lesson, { body: value })}
                      multiline
                      numberOfLines={5}
                      textAlignVertical="top"
                      inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
                    />
                    <TextField
                      label="YouTube bağlantısı"
                      value={draft.youtubeUrl}
                      onChangeText={(value) => updateLessonDraft(lesson, { youtubeUrl: value })}
                      autoCapitalize="none"
                    />
                    <Button
                      label="Dersi Kaydet"
                      variant="primary"
                      size="md"
                      loading={busy}
                      onPress={() => {
                        void run(async () => {
                          const saved = await repo.updateLesson({
                            lessonId: lesson.id,
                            title: draft.title,
                            body: draft.body,
                            ...(draft.blocksVersion === undefined ? {} : { expectedVersion: draft.blocksVersion }),
                            ...(draft.youtubeUrl.trim() === draft.originalYoutubeUrl ? {} : { youtubeUrl: draft.youtubeUrl.trim() || null }),
                          });
                          if (!saved.ok) return saved;
                          setLessonDrafts((current) => {
                            const next = { ...current };
                            delete next[lesson.id];
                            return next;
                          });
                          return saved;
                        }, 'Ders kaydedildi.')
                      }}
                    />

                    <Divider />
                    <Text variant="label">Materyaller ({lesson.materials.length})</Text>
                    {lesson.materials.length === 0 ? (
                      <Text variant="caption" tone="secondary">
                        Henüz materyal yok.
                      </Text>
                    ) : (
                      lesson.materials.map((material) => (
                        <ListRow
                          key={material.id}
                          title={material.title}
                          subtitle={material.url}
                          trailing={
                            <Button
                              label="Sil"
                              variant="ghost"
                              size="md"
                              onPress={() =>
                                setDeleteMaterialTarget({
                                  lessonId: lesson.id,
                                  materialId: material.id,
                                  title: material.title,
                                })
                              }
                            />
                          }
                        />
                      ))
                    )}

                    <View style={isMediumOrLarger ? styles.twoColRow : styles.fieldStack}>
                      <TextField
                        label="Materyal başlığı"
                        value={materialDrafts[lesson.id]?.title ?? ''}
                        onChangeText={(value) =>
                          setMaterialDrafts((previous) => ({
                            ...previous,
                            [lesson.id]: { title: value, url: previous[lesson.id]?.url ?? '' },
                          }))
                        }
                        containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
                      />
                      <TextField
                        label="Materyal bağlantısı (https)"
                        value={materialDrafts[lesson.id]?.url ?? ''}
                        onChangeText={(value) =>
                          setMaterialDrafts((previous) => ({
                            ...previous,
                            [lesson.id]: { title: previous[lesson.id]?.title ?? '', url: value },
                          }))
                        }
                        autoCapitalize="none"
                        containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
                      />
                    </View>
                    <Button
                      label="Materyal Ekle"
                      variant="secondary"
                      size="md"
                      disabled={
                        !(materialDrafts[lesson.id]?.title ?? '').trim()
                        || !(materialDrafts[lesson.id]?.url ?? '').trim()
                      }
                      loading={busy}
                      onPress={() =>
                        void run(async () => {
                          const draftMaterial = materialDrafts[lesson.id]!;
                          const result = await repo.addMaterial({
                            lessonId: lesson.id,
                            title: draftMaterial.title.trim(),
                            url: draftMaterial.url.trim(),
                          });
                          if (result.ok) {
                            setMaterialDrafts((previous) => ({
                              ...previous,
                              [lesson.id]: { title: '', url: '' },
                            }));
                          }
                          return result;
                        }, 'Materyal eklendi.')
                      }
                    />
                  </StudioSubCard>
                );
              })}

              <Divider />
              <TextField
                label="Yeni ders başlığı"
                value={newLessonTitles[module.id] ?? ''}
                onChangeText={(value) =>
                  setNewLessonTitles((previous) => ({ ...previous, [module.id]: value }))
                }
              />
              <Button
                label="Ders Ekle"
                variant="secondary"
                size="md"
                leadingIcon="add-outline"
                disabled={!(newLessonTitles[module.id] ?? '').trim()}
                loading={busy}
                onPress={() =>
                  void run(async () => {
                    const result = await repo.addLesson(module.id, (newLessonTitles[module.id] ?? '').trim());
                    if (result.ok) setNewLessonTitles((previous) => ({ ...previous, [module.id]: '' }));
                    return result;
                  }, 'Ders eklendi.')
                }
              />
            </Card>
          ))}

          {activeLesson ? (
            <QuizBuilder
              key={`${activeLesson.id}-${activeLesson.quiz?.questionCount ?? 0}`}
              repo={repo}
              lessonId={activeLesson.id}
              initialTitle={activeLesson.quiz?.title ?? `${activeLesson.title} Sınavı`}
              onSaved={() => queryClient.invalidateQueries({ queryKey: ['studio', 'local', courseId] })}
            />
          ) : (
            <Card style={styles.card}>
              <StudioSectionHeader
                title="Ders Sınavı Editörü"
                subtitle="Yedi soru tipiyle sınav hazırlamak için yukarıda bir dersteki “Sınav” düğmesine dokunun."
              />
            </Card>
          )}
        </View>
      ) : null}

      {showVersions ? (
        <Card style={styles.card} testID="studio-versions-card">
          <StudioSectionHeader
            title="Sürüm Geçmişi"
            subtitle="Her yayında anlık görüntü alınır. Geri yükleme silme yapmaz; yalnızca var olan kayıtları günceller."
          />
          {versionsQuery.isLoading ? (
            <View style={styles.fieldStack}>
              <Skeleton height={44} />
              <Skeleton height={44} />
            </View>
          ) : versionsQuery.isError ? (
            <ErrorState
              message={(versionsQuery.error as { safeMessage?: string }).safeMessage ?? 'Sürümler okunamadı.'}
              onRetry={() => void versionsQuery.refetch()}
            />
          ) : versionsQuery.data && versionsQuery.data.length > 0 ? (
            versionsQuery.data.map((version, index) => (
              <View key={version.id}>
                {index > 0 ? <Divider /> : null}
                <ListRow
                  title={`v${version.version}`}
                  subtitle={new Date(version.createdAt).toLocaleString(localeTag(getLanguage()))}
                  trailing={
                    <Button
                      label="Geri Yükle"
                      variant="secondary"
                      size="md"
                      loading={busy}
                      onPress={() => setRestoreVersionTarget(version)}
                    />
                  }
                />
              </View>
            ))
          ) : (
            <Text variant="caption" tone="secondary">
              Henüz yayınlanmış sürüm yok.
            </Text>
          )}
        </Card>
      ) : null}

      <BottomSheet
        visible={categoryPickerVisible}
        title="Eğitim Kategorisi"
        onClose={() => setCategoryPickerVisible(false)}
      >
        {categoriesQuery.isLoading ? <Skeleton height={52} /> : categoriesQuery.error ? (
          <ErrorState message="Kategoriler yüklenemedi." onRetry={() => void categoriesQuery.refetch()} />
        ) : (
          [{ id: null, name: 'Kategori yok' }, ...(categoriesQuery.data ?? [])].map((category) => (
            <ListRow
              key={category.id ?? 'none'}
              title={category.name}
              accessibilityLabel={categoryId === category.id ? `${category.name}, seçili` : category.name}
              trailing={categoryId === category.id ? <Badge label="Seçili" tone="info" /> : undefined}
              onPress={() => {
                setCategoryId(category.id);
                setCategoryPickerVisible(false);
              }}
            />
          ))
        )}
      </BottomSheet>
      <Dialog
        visible={reviewConfirmVisible}
        title="Eğitimi İncelemeye Gönder"
        message={`"${course.title}" yöneticinin inceleme kuyruğuna eklenecek.`}
        confirmLabel="Gönder"
        onConfirm={() => {
          setReviewConfirmVisible(false);
          if (canSubmitForReview && !hasUnsavedChanges) {
            void run(() => submitForReview(courseId), 'Eğitim incelemeye gönderildi.');
          }
        }}
        onCancel={() => setReviewConfirmVisible(false)}
      />
      <Dialog
        visible={archiveConfirmVisible}
        title="Eğitimi Arşivle"
        message={`"${course.title}" katalogdan kaldırılacak. Kullanıcı ilerleme kayıtları saklanacak.`}
        confirmLabel="Arşivle"
        destructive
        onConfirm={() => {
          setArchiveConfirmVisible(false);
          if (canArchive && !hasUnsavedChanges) {
            void run(async () => {
              const result = await reviewCourse({ courseId, decision: 'archive', expectedRevision: archiveRevision });
              if (!result.ok && result.error.code === 'CONFLICT') await detail.refetch();
              return result;
            }, 'Eğitim arşivlendi.');
          }
        }}
        onCancel={() => setArchiveConfirmVisible(false)}
      />
      <Dialog
        visible={leaveConfirmVisible}
        title="Kaydedilmemiş Değişiklikler"
        message="Sayfadan ayrılırsanız kaydedilmemiş değişiklikler kaybolacak."
        confirmLabel="Sayfadan Ayrıl"
        cancelLabel="Düzenlemeye Dön"
        destructive
        onConfirm={() => {
          setLeaveConfirmVisible(false);
          safeBack(router, '/studio');
        }}
        onCancel={() => setLeaveConfirmVisible(false)}
      />

      <Dialog
        visible={deleteMaterialTarget !== null}
        title="Materyali Sil"
        message={
          deleteMaterialTarget
            ? `"${deleteMaterialTarget.title}" ders materyallerinden kalıcı olarak kaldırılacak. Devam edilsin mi?`
            : ''
        }
        confirmLabel="Sil"
        destructive
        onConfirm={() => {
          const target = deleteMaterialTarget;
          setDeleteMaterialTarget(null);
          if (target) {
            void run(() => repo.deleteMaterial(target.lessonId, target.materialId), 'Materyal silindi.');
          }
        }}
        onCancel={() => setDeleteMaterialTarget(null)}
      />

      <Dialog
        visible={restoreVersionTarget !== null}
        title="Sürümü Geri Yükle"
        message={
          restoreVersionTarget
            ? `Kurs içeriği v${restoreVersionTarget.version} anlık görüntüsüne geri yüklenecek. Mevcut taslak değişiklikleri güncellenir. Devam edilsin mi?`
            : ''
        }
        confirmLabel="Geri Yükle"
        onConfirm={() => {
          const target = restoreVersionTarget;
          setRestoreVersionTarget(null);
          if (target) {
            void run(async () => {
              const result = await repo.restoreVersion(courseId, target.id);
              if (result.ok) {
                initializedCourseIdRef.current = null;
                setLessonDrafts({});
              }
              return result;
            }, `v${target.version} geri yüklendi.`);
          }
        }}
        onCancel={() => setRestoreVersionTarget(null)}
      />
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  metaStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  card: {
    gap: SPACING.md,
  },
  sectionStack: {
    gap: SPACING.md,
  },
  fieldStack: {
    gap: SPACING.sm,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  buttonGroup: {
    gap: SPACING.sm,
  },
  buttonGroupRow: {
    flexDirection: 'row',
  },
  flexAction: {
    flex: 1,
  },
  flex1: {
    flex: 1,
    minWidth: 0,
  },
  lessonCard: {
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  lessonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  lessonHeaderCompact: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  lessonHeaderActions: {
    flexDirection: 'row',
    gap: SPACING.xs,
    flexWrap: 'wrap',
  },
});
