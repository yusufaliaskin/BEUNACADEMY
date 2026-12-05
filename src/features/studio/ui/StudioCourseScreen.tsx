import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { getLanguage, localeTag } from '@/localization/languageStore';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Result } from '@/contracts/errors';
import type {
  StudioLesson,
  StudioVersion,
} from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { LessonBlocksEditor } from '@/features/studio/ui/LessonBlocksEditor';
import { QuizBuilder } from '@/features/studio/ui/QuizBuilder';
import { Badge, Button, Card, Dialog, ErrorState, Header, ListRow, Screen, Switch, Text, TextField } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';

interface LessonDraft {
  title: string;
  body: string;
  youtubeUrl: string;
}

export function StudioCourseScreen({ courseId }: { courseId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const services = useOptionalAppServices();
  const repo: StudioAdminRepository | null = services?.studio ?? null;

  const detail = useQuery({
    queryKey: ['studio', 'local', courseId],
    enabled: Boolean(repo && courseId),
    queryFn: async () => {
      const result = await repo!.getCourse(courseId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const [courseTitle, setCourseTitle] = useState('');
  const [courseSubtitle, setCourseSubtitle] = useState('');
  const [courseDescription, setCourseDescription] = useState('');
  const [policyRequiresProjects, setPolicyRequiresProjects] = useState(false);
  const [policyRequiresFinal, setPolicyRequiresFinal] = useState(false);
  const [policyMinQuiz, setPolicyMinQuiz] = useState('70');
  const [moduleName, setModuleName] = useState('');
  const [newLessonTitles, setNewLessonTitles] = useState<Record<string, string>>({});
  const [lessonDrafts, setLessonDrafts] = useState<Record<string, LessonDraft>>({});
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [blocksEditorLessonId, setBlocksEditorLessonId] = useState<string | null>(null);
  const [materialDrafts, setMaterialDrafts] = useState<Record<string, { title: string; url: string }>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [unpublishConfirmVisible, setUnpublishConfirmVisible] = useState(false);
  const initialized = useRef(false);

  const versionsQuery = useQuery<readonly StudioVersion[], Error>({
    queryKey: ['studio', 'versions', courseId],
    enabled: Boolean(repo && courseId),
    queryFn: async () => {
      const result = await repo!.listVersions(courseId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  useEffect(() => {
    if (!detail.data) return;
    if (!initialized.current) {
      initialized.current = true;
      setCourseTitle(detail.data.course.title);
      setCourseSubtitle(detail.data.course.subtitle ?? '');
      setCourseDescription(detail.data.course.description ?? '');
      setPolicyRequiresProjects(detail.data.policy.requiresProjects);
      setPolicyRequiresFinal(detail.data.policy.requiresFinal);
      setPolicyMinQuiz(String(detail.data.policy.minQuizPercent));
    }
  }, [detail.data]);

  const run = async (operation: () => Promise<Result<unknown>>, success: string) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await operation();
      if (!result.ok) {
        setMessage(result.error.safeMessage);
        return;
      }
      setMessage(success);
      await queryClient.invalidateQueries();
    } finally {
      setBusy(false);
    }
  };

  if (!repo) {
    return (
      <Screen contentStyle={styles.container}>
        <Header title="İçerik Stüdyosu" showBack onBack={() => router.back()} />
        <ErrorState title="Editör kullanılamıyor" message="Stüdyo bağlantısı hazır değil. Sayfayı yenileyip tekrar deneyin." />
      </Screen>
    );
  }

  if (detail.isLoading) {
    return (
      <Screen contentStyle={styles.container}>
        <Header title="İçerik Stüdyosu" showBack onBack={() => router.back()} />
        <Text variant="body" tone="secondary">Kurs yükleniyor…</Text>
      </Screen>
    );
  }

  if (detail.isError || !detail.data) {
    return (
      <Screen contentStyle={styles.container}>
        <Header title="İçerik Stüdyosu" showBack onBack={() => router.back()} />
        <ErrorState message={(detail.error as { safeMessage?: string } | null)?.safeMessage ?? 'Kurs açılamadı.'} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }

  const course = detail.data.course;
  const allLessons = detail.data.modules.flatMap((module) => module.lessons);
  const activeLesson = allLessons.find((lesson) => lesson.id === activeLessonId) ?? null;
  const updateLessonDraft = (lessonId: string, patch: Partial<LessonDraft>) => {
    setLessonDrafts((previous) => ({ ...previous, [lessonId]: { ...previous[lessonId]!, ...patch } }));
  };
  const selectQuizLesson = (lesson: StudioLesson) => {
    setActiveLessonId(lesson.id);
  };

  return (
    <Screen scroll contentStyle={styles.container} testID="studio-course-editor">
      <Header title={course.title} showBack onBack={() => router.back()} />
      <View style={styles.badgeRow}>
        <Badge label={course.published ? 'Yayında' : 'Taslak'} tone={course.published ? 'success' : 'warning'} />
        <Text variant="caption" tone="secondary">/{course.slug} · v{course.contentVersion}</Text>
      </View>
      {message ? <Text variant="caption" tone="secondary">{message}</Text> : null}

      <Text variant="sectionTitle">Genel bilgiler ve yayın</Text>
      <Card style={styles.card}>
        <Text variant="cardTitle">Kurs Bilgileri</Text>
        <TextField label="Başlık" value={courseTitle} onChangeText={setCourseTitle} />
        <TextField label="Alt Başlık" value={courseSubtitle} onChangeText={setCourseSubtitle} />
        <TextField label="Açıklama" value={courseDescription} onChangeText={setCourseDescription} multiline numberOfLines={6} />
        <Button
          label="Değişiklikleri Kaydet"
          loading={busy}
          onPress={() => void run(() => repo.updateCourse({ courseId, title: courseTitle, subtitle: courseSubtitle, description: courseDescription }), 'Kurs kaydedildi.')}
        />
        <Button
          label={course.published ? 'Yayından Kaldır' : 'Yayınla'}
          variant="secondary"
          loading={busy}
          onPress={() => {
            if (course.published) {
              setUnpublishConfirmVisible(true);
              return;
            }
            void run(() => repo.setCoursePublished(courseId, true), 'Kurs yayınlandı.');
          }}
        />
      </Card>

      <Dialog
        visible={unpublishConfirmVisible}
        title="Yayından Kaldır"
        message="Kurs öğrenci kataloğundan gizlenir ve yeni katılım kabul etmez. Mevcut öğrenci ilerlemesi korunur. Devam edilsin mi?"
        confirmLabel="Yayından Kaldır"
        destructive
        onConfirm={() => {
          setUnpublishConfirmVisible(false);
          void run(() => repo.setCoursePublished(courseId, false), 'Kurs yayından kaldırıldı.');
        }}
        onCancel={() => setUnpublishConfirmVisible(false)}
      />

      <Text variant="sectionTitle">Tamamlama politikası</Text>
      <Card style={styles.card} testID="studio-course-policy">
        <Text variant="cardTitle">Tamamlanma Politikası</Text>
        <Switch label="Mini projeler tamamlanmadan kurs bitmesin" value={policyRequiresProjects} onValueChange={setPolicyRequiresProjects} />
        <Switch label="Final değerlendirmesi geçilmeden kurs bitmesin" value={policyRequiresFinal} onValueChange={setPolicyRequiresFinal} />
        <TextField label="Minimum sınav yüzdesi" value={policyMinQuiz} onChangeText={setPolicyMinQuiz} keyboardType="number-pad" maxLength={3} />
        <Button
          label="Politikayı Kaydet"
          variant="secondary"
          loading={busy}
          onPress={() => void run(() => repo.updateCoursePolicy({
            courseId,
            requiresProjects: policyRequiresProjects,
            requiresFinal: policyRequiresFinal,
            minQuizPercent: Math.max(0, Math.min(100, Number.parseInt(policyMinQuiz, 10) || 70)),
          }), 'Tamamlanma politikası kaydedildi.')}
        />
      </Card>

      <Text variant="sectionTitle">Final değerlendirmesi</Text>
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

      <Text variant="sectionTitle">Müfredat ve dersler</Text>
      <Card style={styles.card}>
        <Text variant="cardTitle">Yeni Modül</Text>
        <TextField label="Modül adı" value={moduleName} onChangeText={setModuleName} />
        <Button
          label="Modül Ekle"
          disabled={!moduleName.trim()}
          loading={busy}
          onPress={() => void run(async () => {
            const result = await repo.addModule(courseId, moduleName.trim());
            if (result.ok) setModuleName('');
            return result;
          }, 'Modül eklendi.')}
        />
      </Card>

      {detail.data.modules.length === 0 ? <Text variant="body" tone="secondary">Henüz modül yok.</Text> : null}
      {detail.data.modules.map((module) => (
        <Card key={module.id} style={styles.card}>
          <Text variant="cardTitle">{module.position}. {module.name}</Text>
          {module.lessons.map((lesson) => {
            const draft = lessonDrafts[lesson.id] ?? { title: lesson.title, body: lesson.body, youtubeUrl: lesson.youtubeUrl ?? '' };
            return (
              <Card key={lesson.id} style={styles.lessonCard}>
                <View style={styles.lessonHeader}>
                  <Text variant="sectionTitle">Ders</Text>
                  <View style={styles.lessonHeaderActions}>
                    <Button label="İçerik Editörü" variant="secondary" size="md" onPress={() => setBlocksEditorLessonId(lesson.id)} testID={`studio-blocks-open-${lesson.id}`} />
                    <Button label="Sınav" variant="secondary" size="md" onPress={() => selectQuizLesson(lesson)} />
                  </View>
                </View>
                {blocksEditorLessonId === lesson.id ? <LessonBlocksEditor repo={repo} lessonId={lesson.id} /> : null}
                <Switch
                  label="Misafir önizlemesinde göster"
                  value={lesson.preview}
                  onValueChange={(value) => void run(() => repo.setLessonPreview(lesson.id, value), 'Önizleme ayarı kaydedildi.')}
                />
                <TextField label="Ders başlığı" value={draft.title} onChangeText={(value) => updateLessonDraft(lesson.id, { title: value })} />
                <TextField label="Ders metni" value={draft.body} onChangeText={(value) => updateLessonDraft(lesson.id, { body: value })} multiline numberOfLines={4} />
                <TextField label="YouTube bağlantısı" value={draft.youtubeUrl} onChangeText={(value) => updateLessonDraft(lesson.id, { youtubeUrl: value })} autoCapitalize="none" />
                <Button
                  label="Dersi Kaydet"
                  loading={busy}
                  onPress={() => void run(async () => {
                    const saved = await repo.updateLesson({ lessonId: lesson.id, title: draft.title, body: draft.body });
                    if (!saved.ok) return saved;
                    if (draft.youtubeUrl.trim()) return repo.addYoutube(lesson.id, draft.youtubeUrl.trim());
                    return saved;
                  }, 'Ders kaydedildi.')}
                />

                <Text variant="label">Materyaller</Text>
                {lesson.materials.length === 0 ? (
                  <Text variant="caption" tone="secondary">Henüz materyal yok.</Text>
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
                          onPress={() => void run(() => repo.deleteMaterial(lesson.id, material.id), 'Materyal silindi.')}
                        />
                      }
                    />
                  ))
                )}
                <TextField
                  label="Materyal başlığı"
                  value={materialDrafts[lesson.id]?.title ?? ''}
                  onChangeText={(value) => setMaterialDrafts((previous) => ({
                    ...previous,
                    [lesson.id]: { title: value, url: previous[lesson.id]?.url ?? '' },
                  }))}
                />
                <TextField
                  label="Materyal bağlantısı (https)"
                  value={materialDrafts[lesson.id]?.url ?? ''}
                  onChangeText={(value) => setMaterialDrafts((previous) => ({
                    ...previous,
                    [lesson.id]: { title: previous[lesson.id]?.title ?? '', url: value },
                  }))}
                  autoCapitalize="none"
                />
                <Button
                  label="Materyal Ekle"
                  variant="secondary"
                  size="md"
                  disabled={!(materialDrafts[lesson.id]?.title ?? '').trim() || !(materialDrafts[lesson.id]?.url ?? '').trim()}
                  loading={busy}
                  onPress={() => void run(async () => {
                    const draftMaterial = materialDrafts[lesson.id]!;
                    const result = await repo.addMaterial({ lessonId: lesson.id, title: draftMaterial.title.trim(), url: draftMaterial.url.trim() });
                    if (result.ok) {
                      setMaterialDrafts((previous) => ({ ...previous, [lesson.id]: { title: '', url: '' } }));
                    }
                    return result;
                  }, 'Materyal eklendi.')}
                />
              </Card>
            );
          })}
          <TextField
            label="Yeni ders başlığı"
            value={newLessonTitles[module.id] ?? ''}
            onChangeText={(value) => setNewLessonTitles((previous) => ({ ...previous, [module.id]: value }))}
          />
          <Button
            label="Ders Ekle"
            variant="secondary"
            disabled={!(newLessonTitles[module.id] ?? '').trim()}
            loading={busy}
            onPress={() => void run(async () => {
              const result = await repo.addLesson(module.id, (newLessonTitles[module.id] ?? '').trim());
              if (result.ok) setNewLessonTitles((previous) => ({ ...previous, [module.id]: '' }));
              return result;
            }, 'Ders eklendi.')}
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
          <Text variant="cardTitle">Sınav Editörü</Text>
          <Text variant="caption" tone="secondary">
            Yedi soru tipiyle sınav hazırlamak için bir derste “Sınav” düğmesine dokunun.
          </Text>
        </Card>
      )}

      <Card style={styles.card} testID="studio-versions-card">
        <Text variant="cardTitle">Sürüm Geçmişi</Text>
        <Text variant="caption" tone="secondary">
          Her yayında anlık görüntü alınır. Geri yükleme silme yapmaz; yalnızca var olan kayıtları günceller.
        </Text>
        {versionsQuery.isLoading ? (
          <Text variant="caption" tone="secondary">Yükleniyor…</Text>
        ) : versionsQuery.isError ? (
          <ErrorState message={(versionsQuery.error as { safeMessage?: string }).safeMessage ?? 'Sürümler okunamadı.'} onRetry={() => void versionsQuery.refetch()} />
        ) : versionsQuery.data && versionsQuery.data.length > 0 ? (
          versionsQuery.data.map((version) => (
            <ListRow
              key={version.id}
              title={`v${version.version}`}
              subtitle={new Date(version.createdAt).toLocaleString(localeTag(getLanguage()))}
              trailing={
                <Button
                  label="Geri yükle"
                  variant="secondary"
                  size="md"
                  loading={busy}
                  onPress={() => void run(
                    () => repo.restoreVersion(courseId, version.id),
                    `v${version.version} geri yüklendi.`,
                  )}
                />
              }
            />
          ))
        ) : (
          <Text variant="caption" tone="secondary">Henüz yayınlanmış sürüm yok.</Text>
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  lessonCard: { gap: SPACING.sm, marginTop: SPACING.sm },
  lessonHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lessonHeaderActions: { flexDirection: 'row', gap: SPACING.xs, flexWrap: 'wrap' },
});