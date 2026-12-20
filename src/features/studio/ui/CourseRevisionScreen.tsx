import React, { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, EmptyState, ErrorState, Header, ListRow, Screen, Skeleton, Text, TextField } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { sanitizeLessonBlocks } from '@/features/learning/domain/lessonContent';
import { LessonBlockRenderer } from '@/features/learning/ui/LessonBlockRenderer';
import { AppError } from '@/contracts/errors';
import { useAppServices } from '@/providers/AppServicesProvider';
import { CourseRevisionRepository, type CourseRevision, type CourseRevisionSnapshot } from '../data/courseRevisionRepository';
import { CourseRevisionEditor } from './CourseRevisionEditor';

const statusLabels: Record<CourseRevision['status'], string> = {
  draft: 'Taslak',
  submitted: 'İnceleme bekliyor',
  changes_requested: 'Düzeltme istendi',
  approved: 'Onaylandı',
  published: 'Yayında',
  rejected: 'Reddedildi',
  restored: 'Geri Yüklendi',
};

interface RevisionDiff {
  courseChanges: string[];
  addedModules: string[];
  removedModules: string[];
  renamedModules: string[];
  addedLessons: string[];
  removedLessons: string[];
  movedLessons: string[];
  addedQuizzes: string[];
  removedQuizzes: string[];
  editedQuizzes: string[];
  finalChanges: string[];
  projectChanges: string[];
  blockDelta: number;
}

function revisionDiff(live: CourseRevisionSnapshot, next: CourseRevisionSnapshot): RevisionDiff {
  const liveModules = new Map(live.modules.map((module) => [module.id, module]));
  const nextModules = new Set(next.modules.map((module) => module.id));
  const liveLessons = new Map(live.lessons.map((lesson) => [lesson.id, lesson]));
  const nextLessons = new Set(next.lessons.map((lesson) => lesson.id));
  const liveQuizzes = new Map(live.quizzes.map((quiz) => [quiz.id, quiz]));
  const nextQuizzes = new Set(next.quizzes.map((quiz) => quiz.id));
  const liveProjects = new Map(live.projects.map((project) => [project.id, project]));
  const nextProjects = new Set(next.projects.map((project) => project.id));
  const editedQuizzes = next.quizzes.filter((quiz) => {
    const before = liveQuizzes.get(quiz.id);
    if (!before) return false;
    const beforeQuestions = live.questions.filter((question) => question.quiz_id === quiz.id).length;
    const nextQuestions = next.questions.filter((question) => question.quiz_id === quiz.id).length;
    return before.title !== quiz.title || before.pass_percent !== quiz.pass_percent
      || beforeQuestions !== nextQuestions;
  }).map((quiz) => quiz.title);
  const finalChanges: string[] = [];
  if (live.finals.length !== next.finals.length) {
    finalChanges.push(next.finals.length === 0 ? 'Final kaldırıldı' : 'Final eklendi veya değiştirildi');
  } else if (live.finalQuestions.length !== next.finalQuestions.length) {
    finalChanges.push('Final soruları değişti');
  }
  const projectChanges = [
    ...next.projects.filter((project) => !liveProjects.has(project.id)).map((project) => `+ ${project.title}`),
    ...live.projects.filter((project) => !nextProjects.has(project.id)).map((project) => `- ${project.title}`),
    ...next.projects.filter((project) => {
      const before = liveProjects.get(project.id);
      return before && (before.title !== project.title || before.description !== project.description);
    }).map((project) => `~ ${project.title}`),
  ];
  const countLines = (value: unknown) => (Array.isArray(value) ? value.length : 0);
  const courseChanges: string[] = [];
  if (live.course.title !== next.course.title) courseChanges.push('Eğitim adı güncellendi');
  if ((live.course.subtitle ?? '') !== (next.course.subtitle ?? '')) courseChanges.push('Kısa açıklama güncellendi');
  if ((live.course.description ?? '') !== (next.course.description ?? '')) courseChanges.push('Açıklama güncellendi');
  if ((live.course.cover_key ?? null) !== (next.course.cover_key ?? null)) courseChanges.push('Kapak değişti');
  if ((live.course.difficulty ?? 'beginner') !== (next.course.difficulty ?? 'beginner')) courseChanges.push('Seviye değişti');
  if ((live.course.estimated_minutes ?? null) !== (next.course.estimated_minutes ?? null)) courseChanges.push('Süre değişti');
  if (countLines(live.course.outcomes_json) !== countLines(next.course.outcomes_json)) courseChanges.push('Öğrenme hedefleri değişti');
  if (countLines(live.course.prerequisites_json) !== countLines(next.course.prerequisites_json)) courseChanges.push('Ön koşullar değişti');
  return {
    courseChanges,
    addedModules: next.modules.filter((module) => !liveModules.has(module.id)).map((module) => module.name),
    removedModules: live.modules.filter((module) => !nextModules.has(module.id)).map((module) => module.name),
    renamedModules: next.modules.filter((module) => {
      const before = liveModules.get(module.id);
      return before && before.name !== module.name;
    }).map((module) => `${liveModules.get(module.id)?.name} → ${module.name}`),
    addedLessons: next.lessons.filter((lesson) => !liveLessons.has(lesson.id)).map((lesson) => lesson.title),
    removedLessons: live.lessons.filter((lesson) => !nextLessons.has(lesson.id)).map((lesson) => lesson.title),
    movedLessons: next.lessons.filter((lesson) => {
      const before = liveLessons.get(lesson.id);
      return before && before.module_id !== lesson.module_id;
    }).map((lesson) => lesson.title),
    addedQuizzes: next.quizzes.filter((quiz) => !liveQuizzes.has(quiz.id)).map((quiz) => quiz.title),
    removedQuizzes: live.quizzes.filter((quiz) => !nextQuizzes.has(quiz.id)).map((quiz) => quiz.title),
    editedQuizzes,
    finalChanges,
    projectChanges,
    blockDelta: next.blocks.length - live.blocks.length,
  };
}

function diffLines(diff: RevisionDiff): string[] {
  const lines = [
    ...diff.courseChanges.map((name) => `~ ${name}`),
    ...diff.addedModules.map((name) => `+ Modül: ${name}`),
    ...diff.removedModules.map((name) => `- Modül: ${name}`),
    ...diff.renamedModules.map((name) => `~ Modül: ${name}`),
    ...diff.addedLessons.map((name) => `+ Ders: ${name}`),
    ...diff.removedLessons.map((name) => `- Ders: ${name}`),
    ...diff.movedLessons.map((name) => `→ Ders taşındı: ${name}`),
    ...diff.addedQuizzes.map((name) => `+ Quiz: ${name}`),
    ...diff.removedQuizzes.map((name) => `- Quiz: ${name}`),
    ...diff.editedQuizzes.map((name) => `~ Quiz: ${name}`),
    ...diff.finalChanges.map((name) => `~ ${name}`),
    ...diff.projectChanges,
  ];
  if (diff.blockDelta !== 0) lines.push(`${diff.blockDelta > 0 ? '+' : ''}${diff.blockDelta} içerik bloğu`);
  return lines;
}

export function revisionQueueKey(accountId: string) {
  return ['account', accountId, 'studio', 'published-revision-reviews'] as const;
}

interface Props {
  accountId: string;
  courseId: string;
  revision?: number;
  admin: boolean;
  onBack: () => void;
}

type RevisionAction = 'open' | 'save' | 'submit' | 'approve' | 'request_changes' | 'publish';

export function CourseRevisionScreen({ accountId, courseId, revision, admin, onBack }: Props) {
  const { accountScope } = useAppServices();
  const repo = useMemo(() => new CourseRevisionRepository(accountId, accountScope), [accountId, accountScope]);
  const client = useQueryClient();
  const detailKey = ['account', accountId, 'studio', 'published-revision', courseId, revision] as const;
  const detail = useQuery({
    queryKey: detailKey,
    enabled: revision !== undefined,
    queryFn: () => repo.get(courseId, revision!),
  });
  const [current, setCurrent] = useState<CourseRevision | null>(null);
  const [pendingSnapshot, setPendingSnapshot] = useState<CourseRevisionSnapshot | null>(null);
  const [lessonId, setLessonId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [confirmExit, setConfirmExit] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const draft = current ?? detail.data;
  const snapshot = pendingSnapshot ?? draft?.snapshot;
  const editing = (draft?.status === 'draft' || draft?.status === 'changes_requested')
    && (!draft.createdBy || draft.createdBy === accountId);
  const mutation = useMutation({
    mutationFn: (action: RevisionAction) => {
      if (action === 'open') return repo.openDraft(courseId);
      if (!draft) throw new Error('missing revision');
      if (action === 'save' && snapshot) return repo.save(draft, snapshot);
      if (action === 'submit') return repo.submit(draft);
      if (action === 'publish') return repo.publish(draft);
      if (action === 'approve' || action === 'request_changes') return repo.review(draft, action, note);
      throw new Error('invalid revision action');
    },
    onSuccess: (saved) => {
      setCurrent(saved);
      setPendingSnapshot(null);
      setNote('');
      setConfirmPublish(false);
      if (revision !== undefined) client.setQueryData(detailKey, saved);
      void client.invalidateQueries({ queryKey: revisionQueueKey(accountId) });
    },
  });
  const busy = mutation.isPending;
  const selectedLesson = snapshot?.lessons.find((lesson) => lesson.id === lessonId);
  const lessonBlocks = snapshot?.blocks.filter((block) => block.lesson_id === lessonId) ?? [];
  const displayError = mutation.error ?? detail.error;
  const editable = editing && !busy;
  const liveDiff = !editing && draft?.live && snapshot ? diffLines(revisionDiff(draft.live, snapshot)) : null;

  return (
    <Screen scroll contentStyle={styles.stack} testID="studio-course-revision">
      <Header title="Eğitim Revizyonu" showBack onBack={() => pendingSnapshot ? setConfirmExit(true) : onBack()} />
      {confirmExit && (
        <Card style={styles.stack}>
          <Text>Kaydedilmemiş değişiklikleriniz var.</Text>
          <Button label="Değişiklikleri At" onPress={onBack} disabled={busy} />
          <Button label="Düzenlemeye Dön" variant="secondary" onPress={() => setConfirmExit(false)} />
        </Card>
      )}
      {displayError && (
        <ErrorState message={displayError instanceof AppError ? displayError.safeMessage : 'Revizyon işlemi tamamlanamadı.'}
          onRetry={detail.error ? () => void detail.refetch() : undefined} />
      )}
      {detail.isLoading && <Skeleton height={120} />}
      {!draft && revision === undefined && !displayError && (
        <Card style={styles.stack}>
          <Text>Yayındaki eğitim, revizyon hazırlanırken kullanıcılara gösterilmeye devam eder.</Text>
          <Button label="Revizyon Taslağını Aç" onPress={() => mutation.mutate('open')} loading={busy} testID="open-revision-draft" />
        </Card>
      )}
      {draft && snapshot && (
        <>
          <Card style={styles.stack}>
            <Text variant="label">{statusLabels[draft.status]}</Text>
            <Text variant="bodySmall" tone="secondary">
              {editing
                ? pendingSnapshot ? 'Kaydedilmemiş değişiklikler var. İncelemeye göndermeden önce taslağı kaydedin.' : 'Taslak düzenlenebilir. Değişiklikler yayınlanan eğitimi etkilemez.'
                : 'Bu revizyon salt okunur. Yayındaki içerik, yetkili yayın işlemi tamamlanana kadar değişmez.'}
            </Text>
            {draft.reviewNote && <Text tone="secondary">{draft.reviewNote}</Text>}
            {editing ? (
              <CourseRevisionEditor snapshot={snapshot} savedLessonIds={draft.snapshot.lessons.map((lesson) => lesson.id)} savedCoverKey={draft.snapshot.course.cover_key ?? null}
                disabled={!editable} onChange={setPendingSnapshot} />
            ) : (
              <>
                <Text variant="sectionTitle">{snapshot.course.title}</Text>
                {typeof snapshot.course.description === 'string' && <Text>{snapshot.course.description}</Text>}
                <Text variant="bodySmall" tone="secondary">
                  {`${snapshot.modules.length} modül · ${snapshot.lessons.length} ders · ${snapshot.quizzes.length} quiz · ${snapshot.finals.length} final · ${snapshot.projects.length} mini proje`}
                </Text>
              </>
            )}
            {editing && (
              <>
                <Button label="Taslağı Kaydet" disabled={busy || !pendingSnapshot || !snapshot.course.title.trim()}
                  onPress={() => mutation.mutate('save')} accessibilityLabel="Revizyon taslağını kaydet" testID="save-revision-draft" />
                <Button label="İncelemeye Gönder" variant="secondary" disabled={busy || Boolean(pendingSnapshot)}
                  onPress={() => mutation.mutate('submit')} accessibilityLabel="Revizyonu incelemeye gönder" testID="submit-revision-draft" />
              </>
            )}
          </Card>
          {liveDiff && (
            <Card style={styles.stack}>
              <Text variant="label">Yayındaki sürüme göre değişiklikler</Text>
              {liveDiff.length === 0 ? (
                <Text tone="secondary">Yayındaki içerikle fark yok.</Text>
              ) : liveDiff.slice(0, 24).map((line, index) => (
                <Text key={`${index}-${line}`} variant="caption" tone={line.startsWith('-') ? 'danger' : line.startsWith('+') ? 'success' : 'secondary'}>
                  {line}
                </Text>
              ))}
              {liveDiff.length > 24 && <Text variant="caption" tone="secondary">{`+${liveDiff.length - 24} değişiklik daha`}</Text>}
            </Card>
          )}
          {!editing && snapshot.modules.map((module) => (
            <Card key={module.id} style={styles.stack}>
              <Text variant="label">{module.name}</Text>
              {snapshot.lessons.filter((lesson) => lesson.module_id === module.id).map((lesson) => (
                <ListRow key={lesson.id} title={lesson.title} onPress={() => setLessonId(lesson.id)} />
              ))}
            </Card>
          ))}
          {!editing && (snapshot.quizzes.length > 0 || snapshot.finals.length > 0) && (
            <Card style={styles.stack}>
              <Text variant="label">Sınavlar</Text>
              {snapshot.quizzes.map((quiz) => (
                <Text key={quiz.id} tone="secondary">
                  {`${quiz.title} · ${snapshot.questions.filter((question) => question.quiz_id === quiz.id).length} soru`}
                </Text>
              ))}
              {snapshot.finals.map((final) => (
                <Text key={final.id} tone="secondary">
                  {`${final.title} · Final · ${snapshot.finalQuestions.filter((question) => question.final_id === final.id).length} soru`}
                </Text>
              ))}
            </Card>
          )}
          {!editing && snapshot.projects.length > 0 && (
            <Card style={styles.stack}>
              <Text variant="label">Mini projeler</Text>
              {snapshot.projects.map((project) => (
                <Text key={project.id} tone="secondary">{project.title}</Text>
              ))}
            </Card>
          )}
          {!editing && selectedLesson && (
            <Card style={styles.stack}>
              <Text variant="label">{selectedLesson.title}</Text>
              {lessonBlocks.map((block) => {
                const blockText = block.payload_json.text;
                if (editing && typeof blockText === 'string') return (
                  <TextField key={block.id} label="İçerik bloğu" value={blockText} editable={editable} multiline
                    onChangeText={(value) => setPendingSnapshot({ ...snapshot, blocks: snapshot.blocks.map((item) =>
                      item.id === block.id ? { ...item, payload_json: { ...item.payload_json, text: value } } : item) })} />
                );
                const [content] = sanitizeLessonBlocks([{
                  id: block.id, lessonId: selectedLesson.id, type: block.type, position: block.position, payload: block.payload_json,
                }]);
                return content ? <LessonBlockRenderer key={block.id} block={content} /> : null;
              })}
            </Card>
          )}
          {admin && draft.status === 'submitted' && (
            <Card style={styles.stack}>
              <TextField label="İnceleme notu" accessibilityLabel="İnceleme notu" value={note} onChangeText={setNote} editable={!busy} multiline />
              <Button label="Onayla" disabled={busy} onPress={() => mutation.mutate('approve')}
                accessibilityLabel="Revizyonu onayla" />
              <Button label="Düzeltme iste" variant="secondary" disabled={busy || !note.trim()}
                onPress={() => mutation.mutate('request_changes')} accessibilityLabel="Düzeltme iste" />
            </Card>
          )}
          {admin && draft.status === 'approved' && (
            <Card style={styles.stack}>
              {confirmPublish ? (
                <>
                  <Text>Onaylanan revizyon mevcut eğitimin yerini alacak.</Text>
                  <Button label="Yayını Onayla" disabled={busy} onPress={() => mutation.mutate('publish')}
                    accessibilityLabel="Revizyon yayını onayla" testID="confirm-publish-course-revision" />
                  <Button label="Vazgeç" variant="secondary" disabled={busy} onPress={() => setConfirmPublish(false)}
                    accessibilityLabel="Yayın onayından vazgeç" />
                </>
              ) : <Button label="Revizyonu Yayınla" onPress={() => setConfirmPublish(true)}
                accessibilityLabel="Revizyonu yayınla" />}
            </Card>
          )}
        </>
      )}
      {!draft && !detail.isLoading && revision !== undefined && !displayError &&
        <EmptyState title="Revizyon bulunamadı" icon="document-text-outline" />}
    </Screen>
  );
}

const styles = StyleSheet.create({ stack: { gap: SPACING.md } });
