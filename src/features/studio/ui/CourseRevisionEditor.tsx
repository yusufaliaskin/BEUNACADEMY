import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Button, Card, Chip, IconButton, Segment, Switch, Text, TextField } from '@/design-system/primitives';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useTheme } from '@/providers/ThemeProvider';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { defaultAccountScopeManager } from '@/services/auth/accountScope';
import {
  MAX_COURSE_VIDEO_BYTES,
  isStorageMediaUri,
  pickCourseVideo,
  uploadCourseVideo,
} from '@/features/media/services/courseMedia';
import { LessonVideoPlayer } from '@/features/media/ui/LessonVideoPlayer';
import { sanitizeMediaUri } from '@/features/learning/domain/lessonContent';
import { StudioCoverField } from './StudioCoverField';
import type {
  CourseRevisionSnapshot,
  RevisionBlock,
  RevisionFinal,
  RevisionFinalQuestion,
  RevisionLesson,
  RevisionModule,
  RevisionOption,
  RevisionProject,
  RevisionQuestion,
  RevisionQuiz,
} from '../data/courseRevisionRepository';

export type RevisionTab = 'course' | 'curriculum' | 'exams' | 'projects';

const TABS: readonly { value: RevisionTab; label: string }[] = [
  { value: 'course', label: 'Eğitim' },
  { value: 'curriculum', label: 'Müfredat' },
  { value: 'exams', label: 'Sınavlar' },
  { value: 'projects', label: 'Projeler' },
];

const LESSON_TYPES = [
  { value: 'reading', label: 'Okuma' },
  { value: 'video', label: 'Video' },
  { value: 'quiz', label: 'Quiz' },
  { value: 'practice', label: 'Pratik' },
] as const;

const COMPLETION_RULES = [
  { value: 'view', label: 'Görüntüleme' },
  { value: 'quiz_pass', label: 'Quiz geçme' },
] as const;

type AnyQuestion = {
  id: string;
  type: string;
  prompt: string;
  payload_json: Record<string, unknown>;
  explanation?: string | null;
  points: number;
  position: number;
} & Record<string, unknown>;

interface EditorProps {
  snapshot: CourseRevisionSnapshot;
  savedLessonIds?: readonly string[];
  savedCoverKey?: string | null;
  disabled: boolean;
  onChange: (next: CourseRevisionSnapshot) => void;
}

interface QuestionsProps {
  questions: readonly AnyQuestion[];
  options: readonly RevisionOption[];
  parentKey: 'quiz_id' | 'final_id';
  parentId: string;
  idPrefix: string;
  disabled: boolean;
  onChangeQuestions: (next: AnyQuestion[]) => void;
  onChangeOptions: (next: RevisionOption[]) => void;
}

function linesOf(value: unknown): string {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').join('\n') : '';
}

function parseLines(value: string): string[] {
  return value.split('\n').map((line) => line.trim()).filter(Boolean);
}

function move<T>(items: readonly T[], index: number, delta: number): T[] {
  const target = index + delta;
  if (index < 0 || target < 0 || target >= items.length) return [...items];
  const next = [...items];
  const current = next[index];
  const other = next[target];
  if (current === undefined || other === undefined) return next;
  next[index] = other;
  next[target] = current;
  return next;
}

function reorderGroup<T>(items: readonly T[], member: (item: T) => boolean, index: number, delta: number): T[] {
  const group = items.filter(member);
  const current = group[index];
  const target = group[index + delta];
  if (!current || !target) return [...items];
  return items.map((item) => (item === current ? target : item === target ? current : item));
}

/** Owner-only controls for a draft revision. Every change stays inside the snapshot. */
export function CourseRevisionEditor({ snapshot, savedLessonIds = [], savedCoverKey, disabled, onChange }: EditorProps) {
  const [tab, setTab] = useState<RevisionTab>('course');
  const [lessonId, setLessonId] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const metrics = useWindowSizeClass();
  const { colors } = useTheme();
  const update = (patch: Partial<CourseRevisionSnapshot>) => onChange({ ...snapshot, ...patch });

  return (
    <View style={styles.stack}>
      {metrics.width < 420 ? (
        <View
          testID="revision-editor-tabs"
          accessibilityRole="tablist"
          style={[styles.compactTabs, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}
        >
          {TABS.map((option) => {
            const selected = option.value === tab;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="tab"
                accessibilityLabel={option.label}
                accessibilityState={{ selected }}
                disabled={disabled}
                onPress={() => setTab(option.value)}
                style={[
                  styles.compactTab,
                  {
                    minHeight: getMinTouchTarget(),
                    borderRadius: RADIUS.control,
                    backgroundColor: selected ? colors.surface : 'transparent',
                    borderColor: selected ? colors.border.subtle : 'transparent',
                  },
                ]}
              >
                <Text variant="label" tone={selected ? 'primary' : 'secondary'} numberOfLines={1}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : <Segment options={TABS} value={tab} onChange={setTab} testID="revision-editor-tabs" />}
      {tab === 'course' && <CourseDetails snapshot={snapshot} savedCoverKey={savedCoverKey} disabled={disabled} onChange={onChange} />}
      {tab === 'curriculum' && (
        <CurriculumEditor
          snapshot={snapshot}
          savedLessonIds={savedLessonIds}
          disabled={disabled}
          update={update}
          lessonId={lessonId}
          setLessonId={setLessonId}
          mediaError={mediaError}
          setMediaError={setMediaError}
        />
      )}
      {tab === 'exams' && <ExamsEditor snapshot={snapshot} disabled={disabled} update={update} />}
      {tab === 'projects' && <ProjectsEditor snapshot={snapshot} disabled={disabled} update={update} />}
    </View>
  );
}

function CourseDetails({ snapshot, savedCoverKey, disabled, onChange }: EditorProps) {
  const course = snapshot.course;
  const setCourse = (patch: Partial<CourseRevisionSnapshot['course']>) =>
    onChange({ ...snapshot, course: { ...course, ...patch } });
  return (
    <View style={styles.stack}>
      <StudioCoverField
        courseId={course.id}
        coverKey={course.cover_key ?? null}
        savedCoverKey={savedCoverKey}
        disabled={disabled}
        onUploaded={(coverKey) => setCourse({ cover_key: coverKey })}
      />
      <TextField label="Eğitim adı" testID="course-revision-title" value={course.title} editable={!disabled}
        onChangeText={(title) => setCourse({ title })} />
      <TextField label="Kısa açıklama" value={course.subtitle ?? ''} editable={!disabled}
        onChangeText={(subtitle) => setCourse({ subtitle })} />
      <TextField label="Açıklama" multiline value={course.description ?? ''} editable={!disabled}
        onChangeText={(description) => setCourse({ description })} />
      <Segment
        options={[
          { value: 'beginner', label: 'Başlangıç' },
          { value: 'intermediate', label: 'Orta' },
          { value: 'advanced', label: 'İleri' },
        ]}
        value={course.difficulty === 'intermediate' || course.difficulty === 'advanced' ? course.difficulty : 'beginner'}
        onChange={(difficulty) => !disabled && setCourse({ difficulty })}
      />
      <TextField label="Tahmini süre (dakika)" keyboardType="numeric"
        value={course.estimated_minutes === null || course.estimated_minutes === undefined ? '' : String(course.estimated_minutes)}
        editable={!disabled}
        onChangeText={(value) => setCourse({ estimated_minutes: value.trim() ? Number.parseInt(value, 10) || 0 : null })} />
      <TextField label="Öğrenme hedefleri (her satır bir hedef)" multiline editable={!disabled}
        value={linesOf(course.outcomes_json)}
        onChangeText={(value) => setCourse({ outcomes_json: parseLines(value) })} />
      <TextField label="Ön koşullar (her satır bir madde)" multiline editable={!disabled}
        value={linesOf(course.prerequisites_json)}
        onChangeText={(value) => setCourse({ prerequisites_json: parseLines(value) })} />
    </View>
  );
}

function RevisionVideoPreview({ courseId, lessonId, uri }: { courseId: string; lessonId: string; uri: string }) {
  const [open, setOpen] = useState(false);
  const safeUri = sanitizeMediaUri(uri);
  if (!safeUri || (isStorageMediaUri(safeUri) &&
    !safeUri.startsWith(`storage://course-media/courses/${courseId}/${lessonId}/`))) return null;
  return (
    <View style={styles.stack}>
      <Button label={open ? 'Video önizlemesini kapat' : 'Videoyu önizle'} variant="secondary" size="sm"
        onPress={() => setOpen((value) => !value)} />
      {open && <LessonVideoPlayer lessonId={lessonId} uri={safeUri} trackProgress={false} testID="revision-video-preview" />}
    </View>
  );
}

interface CurriculumProps extends Omit<EditorProps, 'onChange'> {
  update: (patch: Partial<CourseRevisionSnapshot>) => void;
  lessonId: string | null;
  setLessonId: (id: string | null) => void;
  mediaError: string | null;
  setMediaError: (message: string | null) => void;
}

function CurriculumEditor({ snapshot, savedLessonIds = [], disabled, update, lessonId, setLessonId, mediaError, setMediaError }: CurriculumProps) {
  const isCompact = useWindowSizeClass().width < 420;
  const { colors } = useTheme();
  const [upload, setUpload] = useState<{ lessonId: string; percent: number; cancel: () => void } | null>(null);
  const accountScope = useOptionalAppServices()?.accountScope ?? defaultAccountScopeManager;
  const latestRef = useRef({ snapshot, savedLessonIds, disabled, update });
  const generationRef = useRef(0);
  const busyRef = useRef(false);
  const transferRef = useRef<ReturnType<typeof uploadCourseVideo> | null>(null);
  useLayoutEffect(() => { latestRef.current = { snapshot, savedLessonIds, disabled, update }; }, [snapshot, savedLessonIds, disabled, update]);
  useEffect(() => {
    const invalidate = () => {
      generationRef.current += 1;
      busyRef.current = false;
      transferRef.current?.cancel();
      transferRef.current = null;
    };
    const unsubscribe = accountScope.onTransition(() => {
      invalidate();
      setUpload(null);
      setMediaError(null);
    });
    return () => { unsubscribe(); invalidate(); };
  }, [accountScope, setMediaError, setUpload]);

  const lessonsOf = (moduleId: string) => snapshot.lessons.filter((lesson) => lesson.module_id === moduleId);
  const selected = snapshot.lessons.find((lesson) => lesson.id === lessonId) ?? null;

  const addModule = () => {
    const module: RevisionModule = {
      id: `mod-${randomUUID()}`, course_id: snapshot.course.id, name: 'Yeni modül',
      description: '', position: snapshot.modules.length + 1,
    };
    update({ modules: [...snapshot.modules, module] });
  };
  const addLesson = (moduleId: string) => {
    const lesson: RevisionLesson = {
      id: `lesson-${randomUUID()}`, module_id: moduleId, title: 'Yeni ders', type: 'reading',
      estimated_minutes: null, objective: null, blocks_version: 1, completion_rule: 'view',
      preview: false, position: lessonsOf(moduleId).length + 1, xp_reward: 10,
    };
    update({ lessons: [...snapshot.lessons, lesson] });
    setLessonId(lesson.id);
  };
  const deleteModule = (module: RevisionModule) => {
    const removedLessons = new Set(lessonsOf(module.id).map((lesson) => lesson.id));
    const removedQuizzes = new Set(snapshot.quizzes.filter((quiz) => quiz.lesson_id && removedLessons.has(quiz.lesson_id)).map((quiz) => quiz.id));
    update({
      modules: snapshot.modules.filter((item) => item.id !== module.id),
      lessons: snapshot.lessons.filter((lesson) => lesson.module_id !== module.id),
      blocks: snapshot.blocks.filter((block) => !removedLessons.has(block.lesson_id)),
      assets: snapshot.assets.filter((asset) => !removedLessons.has(asset.lesson_id)),
      quizzes: snapshot.quizzes.filter((quiz) => !removedQuizzes.has(quiz.id)),
      questions: snapshot.questions.filter((question) => !removedQuizzes.has(question.quiz_id)),
      options: snapshot.options.filter((option) => !snapshot.questions.some((question) =>
        question.id === option.question_id && removedQuizzes.has(question.quiz_id))),
    });
  };
  const deleteLesson = (lesson: RevisionLesson) => {
    const quizIds = new Set(snapshot.quizzes.filter((quiz) => quiz.lesson_id === lesson.id).map((quiz) => quiz.id));
    update({
      lessons: snapshot.lessons.filter((item) => item.id !== lesson.id),
      blocks: snapshot.blocks.filter((block) => block.lesson_id !== lesson.id),
      assets: snapshot.assets.filter((asset) => asset.lesson_id !== lesson.id),
      quizzes: snapshot.quizzes.filter((quiz) => !quizIds.has(quiz.id)),
      questions: snapshot.questions.filter((question) => !quizIds.has(question.quiz_id)),
      options: snapshot.options.filter((option) => !snapshot.questions.some((question) =>
        question.id === option.question_id && quizIds.has(question.quiz_id))),
    });
    if (lessonId === lesson.id) setLessonId(null);
  };

  const startVideoUpload = async (lesson: RevisionLesson) => {
    if (busyRef.current || !latestRef.current.savedLessonIds.includes(lesson.id)) return;
    busyRef.current = true;
    const generation = generationRef.current;
    const courseId = snapshot.course.id;
    const valid = () => generationRef.current === generation && !latestRef.current.disabled &&
      latestRef.current.snapshot.course.id === courseId &&
      latestRef.current.savedLessonIds.includes(lesson.id) &&
      latestRef.current.snapshot.lessons.some((item) => item.id === lesson.id);
    const cancel = () => {
      generationRef.current += 1;
      busyRef.current = false;
      transferRef.current?.cancel();
      transferRef.current = null;
      setUpload(null);
    };
    setMediaError(null);
    setUpload({ lessonId: lesson.id, percent: 0, cancel });
    try {
      const picked = await pickCourseVideo();
      if (!valid()) return;
      if (!picked.ok) { setMediaError(picked.error.safeMessage); return; }
      if (!picked.data) return;
      if (picked.data.sizeBytes !== null && picked.data.sizeBytes > MAX_COURSE_VIDEO_BYTES) {
        setMediaError('Video 50 MB sınırını aşıyor.');
        return;
      }
      const handle = uploadCourseVideo(
        { courseId, lessonId: lesson.id, video: picked.data, accountScope },
        (percent) => { if (valid()) setUpload({ lessonId: lesson.id, percent, cancel }); },
      );
      transferRef.current = handle;
      const result = await handle.promise;
      if (!valid()) return;
      if (!result.ok) { setMediaError(result.error.safeMessage); return; }
      const current = latestRef.current.snapshot;
      const block: RevisionBlock = {
        id: `block-${randomUUID()}`, lesson_id: lesson.id, type: 'video',
        position: current.blocks.filter((item) => item.lesson_id === lesson.id).length + 1,
        payload_json: { provider: 'native', uri: result.data.storageUri, url: result.data.storageUri, caption: '' },
      };
      latestRef.current.update({ blocks: [...current.blocks, block] });
    } catch {
      if (valid()) setMediaError('Video yüklenemedi.');
    } finally {
      if (generationRef.current === generation) {
        busyRef.current = false;
        transferRef.current = null;
        setUpload(null);
      }
    }
  };

  return (
    <View style={styles.stack}>
      {snapshot.modules.map((module, moduleIndex) => {
        const lessons = lessonsOf(module.id);
        return (
          <Card key={module.id} style={styles.stack}>
            <View style={styles.rowBetween}>
              <Text variant="label">{`Modül ${moduleIndex + 1}`}</Text>
              <View style={styles.row}>
                <IconButton name="chevron-up" accessibilityLabel="Modülü yukarı taşı" disabled={disabled || moduleIndex === 0}
                  onPress={() => update({ modules: move(snapshot.modules, moduleIndex, -1) })} />
                <IconButton name="chevron-down" accessibilityLabel="Modülü aşağı taşı"
                  disabled={disabled || moduleIndex === snapshot.modules.length - 1}
                  onPress={() => update({ modules: move(snapshot.modules, moduleIndex, 1) })} />
                <IconButton name="trash-outline" accessibilityLabel="Modülü kaldır" disabled={disabled}
                  onPress={() => deleteModule(module)} />
              </View>
            </View>
            <TextField label="Modül adı" value={module.name} editable={!disabled}
              onChangeText={(name) => update({ modules: snapshot.modules.map((item) => item.id === module.id ? { ...item, name } : item) })} />
            {lessons.map((lesson, lessonIndex) => (
              <View key={lesson.id} style={[styles.rowBetween, styles.lessonRow, { borderTopColor: colors.border.subtle }, isCompact && styles.lessonRowCompact]}>
                <Text variant="body" onPress={() => setLessonId(lesson.id)} style={isCompact ? styles.lessonTitleCompact : undefined}>
                  {`${lessonIndex + 1}. ${lesson.title}`}
                </Text>
                <View style={[styles.row, isCompact && styles.lessonActionsCompact]}>
                  <IconButton name="create-outline" accessibilityLabel="Dersi düzenle" disabled={disabled}
                    onPress={() => setLessonId(lesson.id)} />
                  <IconButton name="chevron-up" accessibilityLabel="Dersi yukarı taşı" disabled={disabled || lessonIndex === 0}
                    onPress={() => update({ lessons: reorderGroup(snapshot.lessons, (item) => item.module_id === module.id, lessonIndex, -1) })} />
                  <IconButton name="chevron-down" accessibilityLabel="Dersi aşağı taşı"
                    disabled={disabled || lessonIndex === lessons.length - 1}
                    onPress={() => update({ lessons: reorderGroup(snapshot.lessons, (item) => item.module_id === module.id, lessonIndex, 1) })} />
                  <IconButton name="trash-outline" accessibilityLabel="Dersi kaldır" disabled={disabled}
                    onPress={() => deleteLesson(lesson)} />
                </View>
              </View>
            ))}
            <Button label="Ders ekle" variant="secondary" leadingIcon="add" disabled={disabled}
              onPress={() => addLesson(module.id)} testID={`revision-add-lesson-${module.id}`} />
          </Card>
        );
      })}
      <Button label="Modül ekle" leadingIcon="add" disabled={disabled} onPress={addModule}
        testID="revision-add-module" />

      {selected && (
        <Card style={styles.stack}>
          <Text variant="sectionTitle">Ders düzenle</Text>
          <TextField label="Ders başlığı" value={selected.title} editable={!disabled}
            onChangeText={(title) => update({ lessons: snapshot.lessons.map((item) => item.id === selected.id ? { ...item, title } : item) })} />
          <Segment options={LESSON_TYPES} value={(selected.type as typeof LESSON_TYPES[number]['value']) ?? 'reading'}
            onChange={(type) => !disabled && update({ lessons: snapshot.lessons.map((item) => item.id === selected.id ? { ...item, type } : item) })} />
          <Segment options={COMPLETION_RULES}
            value={selected.completion_rule === 'quiz_pass' ? 'quiz_pass' : 'view'}
            onChange={(completion_rule) => !disabled && update({ lessons: snapshot.lessons.map((item) => item.id === selected.id ? { ...item, completion_rule } : item) })} />
          <Switch label="Önizleme dersi" value={selected.preview === true} disabled={disabled}
            onValueChange={(preview) => update({ lessons: snapshot.lessons.map((item) => item.id === selected.id ? { ...item, preview } : item) })} />
          <Text variant="caption" tone="secondary">Dersi başka modüle taşı</Text>
          <View style={styles.wrap}>
            {snapshot.modules.map((module) => (
              <Chip key={module.id} label={module.name} selected={module.id === selected.module_id} disabled={disabled}
                onPress={() => update({ lessons: snapshot.lessons.map((item) => item.id === selected.id ? { ...item, module_id: module.id } : item) })} />
            ))}
          </View>
          <Text variant="label">İçerik blokları</Text>
          {snapshot.blocks.filter((block) => block.lesson_id === selected.id).map((block, blockIndex, blocks) => {
            const text = typeof block.payload_json.text === 'string' ? block.payload_json.text : null;
            const videoUri = typeof block.payload_json.uri === 'string' ? block.payload_json.uri
              : typeof block.payload_json.url === 'string' ? block.payload_json.url : typeof block.payload_json.videoUrl === 'string' ? block.payload_json.videoUrl : null;
            return (
              <Card key={block.id} style={styles.stack}>
                <View style={styles.rowBetween}>
                  <Text variant="caption" tone="secondary">{block.type}</Text>
                  <View style={styles.row}>
                    <IconButton name="chevron-up" accessibilityLabel="Bloğu yukarı taşı" disabled={disabled || blockIndex === 0}
                      onPress={() => update({ blocks: reorderGroup(snapshot.blocks, (item) => item.lesson_id === selected.id, blockIndex, -1) })} />
                    <IconButton name="chevron-down" accessibilityLabel="Bloğu aşağı taşı"
                      disabled={disabled || blockIndex === blocks.length - 1}
                      onPress={() => update({ blocks: reorderGroup(snapshot.blocks, (item) => item.lesson_id === selected.id, blockIndex, 1) })} />
                    <IconButton name="trash-outline" accessibilityLabel="Bloğu kaldır" disabled={disabled}
                      onPress={() => update({ blocks: snapshot.blocks.filter((item) => item.id !== block.id) })} />
                  </View>
                </View>
                {text !== null && (
                  <TextField label="Metin" multiline value={text} editable={!disabled}
                    onChangeText={(value) => update({ blocks: snapshot.blocks.map((item) => item.id === block.id
                      ? { ...item, payload_json: { ...item.payload_json, text: value } } : item) })} />
                )}
                {videoUri !== null && (
                  <TextField label={block.type === 'youtube' ? 'YouTube bağlantısı' : 'Video adresi'}
                    value={videoUri} editable={!disabled} autoCapitalize="none"
                    onChangeText={(value) => update({ blocks: snapshot.blocks.map((item) => item.id === block.id
                      ? { ...item, payload_json: block.type === 'youtube' ? { ...item.payload_json, url: value } : { ...item.payload_json, uri: value, url: value } } : item) })} />
                )}
                {block.type === 'video' && videoUri !== null && (
                  <RevisionVideoPreview key={`${selected.id}:${block.id}:${videoUri}`} courseId={snapshot.course.id} lessonId={selected.id} uri={videoUri} />
                )}
                {text === null && videoUri === null && (
                  <Text variant="caption" tone="secondary">Bu blok türü burada salt okunur.</Text>
                )}
              </Card>
            );
          })}
          <View style={styles.wrap}>
            <Button label="Metin bloğu" variant="secondary" disabled={disabled} onPress={() => {
              const position = snapshot.blocks.filter((block) => block.lesson_id === selected.id).length + 1;
              update({ blocks: [...snapshot.blocks, {
                id: `block-${randomUUID()}`, lesson_id: selected.id, type: 'markdown', position,
                payload_json: { text: '', format: 'markdown' },
              }] });
            }} />
            <Button label="Video adresi" variant="secondary" disabled={disabled} onPress={() => {
              const position = snapshot.blocks.filter((block) => block.lesson_id === selected.id).length + 1;
              update({ blocks: [...snapshot.blocks, {
                id: `block-${randomUUID()}`, lesson_id: selected.id, type: 'video', position,
                payload_json: { provider: 'native', uri: '', url: '' },
              }] });
            }} />
            <Button label="YouTube" variant="secondary" disabled={disabled} onPress={() => {
              const position = snapshot.blocks.filter((block) => block.lesson_id === selected.id).length + 1;
              update({ blocks: [...snapshot.blocks, {
                id: `block-${randomUUID()}`, lesson_id: selected.id, type: 'youtube', position,
                payload_json: { url: '' },
              }] });
            }} />
            <Button label={upload?.lessonId === selected.id ? `Yükleniyor %${upload.percent}` : 'Video yükle'}
              variant="secondary" leadingIcon="cloud-upload-outline"
              disabled={disabled || Boolean(upload) || !savedLessonIds.includes(selected.id)} onPress={() => void startVideoUpload(selected)} />
            {!savedLessonIds.includes(selected.id) && (
              <Text variant="caption" tone="secondary">Video yüklemek için önce “Taslağı Kaydet” seçeneğini kullanın.</Text>
            )}
            {upload?.lessonId === selected.id && (
              <Button label="İptal" variant="secondary" onPress={() => { upload.cancel(); setUpload(null); }} />
            )}
          </View>
          {mediaError && <Text variant="caption" tone="danger" accessibilityRole="alert">{mediaError}</Text>}
          <Button label="Bu dersi kaldır" variant="secondary" disabled={disabled}
            onPress={() => deleteLesson(selected)} />
        </Card>
      )}
    </View>
  );
}

function ExamsEditor({ snapshot, disabled, update }: Omit<EditorProps, 'onChange'> & { update: (patch: Partial<CourseRevisionSnapshot>) => void }) {
  const lessonName = (quiz: RevisionQuiz) =>
    snapshot.lessons.find((lesson) => lesson.id === quiz.lesson_id)?.title ?? 'Derse bağlı değil';
  const addQuiz = () => {
    const quiz: RevisionQuiz = {
      id: `quiz-${randomUUID()}`, lesson_id: snapshot.lessons[0]?.id ?? null, course_id: snapshot.course.id,
      title: 'Yeni quiz', description: '', quiz_version: 1, question_count: 0,
      time_limit_seconds: null, pass_percent: 70, xp_reward: 25, position: snapshot.quizzes.length + 1,
    };
    update({ quizzes: [...snapshot.quizzes, quiz] });
  };
  const addFinal = () => {
    const final: RevisionFinal = {
      id: `final-${randomUUID()}`, course_id: snapshot.course.id, title: `${snapshot.course.title} Final Sınavı`,
      description: '', version: 1, pass_percent: 70, time_limit_seconds: null, published: true,
    };
    update({ finals: [final] });
  };
  const deleteQuiz = (quiz: RevisionQuiz) => {
    const questionIds = new Set(snapshot.questions.filter((question) => question.quiz_id === quiz.id).map((question) => question.id));
    update({
      quizzes: snapshot.quizzes.filter((item) => item.id !== quiz.id),
      questions: snapshot.questions.filter((question) => question.quiz_id !== quiz.id),
      options: snapshot.options.filter((option) => !questionIds.has(option.question_id)),
    });
  };
  const deleteFinal = (final: RevisionFinal) => {
    const questionIds = new Set(snapshot.finalQuestions.filter((question) => question.final_id === final.id).map((question) => question.id));
    update({
      finals: snapshot.finals.filter((item) => item.id !== final.id),
      finalQuestions: snapshot.finalQuestions.filter((question) => question.final_id !== final.id),
      finalOptions: snapshot.finalOptions.filter((option) => !questionIds.has(option.question_id)),
    });
  };
  const final = snapshot.finals[0] ?? null;

  return (
    <View style={styles.stack}>
      <Text variant="sectionTitle">Ders quizleri</Text>
      {snapshot.quizzes.map((quiz) => {
        const questions = snapshot.questions.filter((question) => question.quiz_id === quiz.id);
        const options = snapshot.options.filter((option) => questions.some((question) => question.id === option.question_id));
        return (
          <Card key={quiz.id} style={styles.stack}>
            <View style={styles.rowBetween}>
              <Text variant="label">{lessonName(quiz)}</Text>
              <IconButton name="trash-outline" accessibilityLabel="Quizi kaldır" disabled={disabled}
                onPress={() => deleteQuiz(quiz)} />
            </View>
            <TextField label="Quiz adı" value={quiz.title} editable={!disabled}
              onChangeText={(title) => update({ quizzes: snapshot.quizzes.map((item) => item.id === quiz.id ? { ...item, title } : item) })} />
            <View style={styles.row}>
              <View style={styles.flex}>
                <TextField label="Geçme yüzdesi" keyboardType="numeric" value={String(quiz.pass_percent)}
                  editable={!disabled}
                  onChangeText={(value) => update({ quizzes: snapshot.quizzes.map((item) => item.id === quiz.id
                    ? { ...item, pass_percent: Math.min(100, Math.max(0, Number.parseInt(value, 10) || 0)) } : item) })} />
              </View>
              <View style={styles.flex}>
                <TextField label="Süre (sn)" keyboardType="numeric"
                  value={quiz.time_limit_seconds === null || quiz.time_limit_seconds === undefined ? '' : String(quiz.time_limit_seconds)}
                  editable={!disabled}
                  onChangeText={(value) => update({ quizzes: snapshot.quizzes.map((item) => item.id === quiz.id
                    ? { ...item, time_limit_seconds: value.trim() ? Number.parseInt(value, 10) || null : null } : item) })} />
              </View>
            </View>
            <Text variant="caption" tone="secondary">Bağlı ders</Text>
            <View style={styles.wrap}>
              {snapshot.lessons.map((lesson) => (
                <Chip key={lesson.id} label={lesson.title} selected={quiz.lesson_id === lesson.id} disabled={disabled}
                  onPress={() => update({ quizzes: snapshot.quizzes.map((item) => item.id === quiz.id ? { ...item, lesson_id: lesson.id } : item) })} />
              ))}
              <Chip label="Derse bağlama" selected={!quiz.lesson_id} disabled={disabled}
                onPress={() => update({ quizzes: snapshot.quizzes.map((item) => item.id === quiz.id ? { ...item, lesson_id: null } : item) })} />
            </View>
            <QuestionsEditor
              questions={questions} options={options} parentKey="quiz_id" parentId={quiz.id} idPrefix="question" disabled={disabled}
              onChangeQuestions={(next) => update({
                questions: [...snapshot.questions.filter((question) => question.quiz_id !== quiz.id), ...next] as unknown as RevisionQuestion[],
                quizzes: snapshot.quizzes.map((item) => item.id === quiz.id ? { ...item, question_count: next.length } : item),
              })}
              onChangeOptions={(next) => update({
                options: [...snapshot.options.filter((option) => !options.some((current) => current.id === option.id)), ...next] as RevisionOption[],
              })}
            />
          </Card>
        );
      })}
      <Button label="Quiz ekle" variant="secondary" leadingIcon="add" disabled={disabled} onPress={addQuiz}
        testID="revision-add-quiz" />

      <Text variant="sectionTitle">Final sınavı</Text>
      {final ? (
        <Card style={styles.stack}>
          <View style={styles.rowBetween}>
            <Text variant="label">Final</Text>
            <IconButton name="trash-outline" accessibilityLabel="Finali kaldır" disabled={disabled}
              onPress={() => deleteFinal(final)} />
          </View>
          <TextField label="Final adı" value={final.title} editable={!disabled}
            onChangeText={(title) => update({ finals: snapshot.finals.map((item) => item.id === final.id ? { ...item, title } : item) })} />
          <TextField label="Açıklama" multiline value={final.description ?? ''} editable={!disabled}
            onChangeText={(description) => update({ finals: snapshot.finals.map((item) => item.id === final.id ? { ...item, description } : item) })} />
          <TextField label="Geçme yüzdesi" keyboardType="numeric" value={String(final.pass_percent)} editable={!disabled}
            onChangeText={(value) => update({ finals: snapshot.finals.map((item) => item.id === final.id
              ? { ...item, pass_percent: Math.min(100, Math.max(0, Number.parseInt(value, 10) || 0)) } : item) })} />
          <QuestionsEditor
            questions={snapshot.finalQuestions as unknown as AnyQuestion[]}
            options={snapshot.finalOptions}
            parentKey="final_id" parentId={final.id} idPrefix="fq" disabled={disabled}
            onChangeQuestions={(next) => update({ finalQuestions: next as unknown as RevisionFinalQuestion[] })}
            onChangeOptions={(next) => update({ finalOptions: next })}
          />
        </Card>
      ) : (
        <Button label="Final ekle" variant="secondary" leadingIcon="add" disabled={disabled} onPress={addFinal}
          testID="revision-add-final" />
      )}
    </View>
  );
}

function QuestionsEditor({ questions, options, parentKey, parentId, idPrefix, disabled, onChangeQuestions, onChangeOptions }: QuestionsProps) {
  const optionsOf = (questionId: string) => options.filter((option) => option.question_id === questionId);
  const addQuestion = () => {
    const question: AnyQuestion = {
      id: `${idPrefix}-${randomUUID()}`, [parentKey]: parentId, type: 'single', prompt: 'Yeni soru',
      payload_json: {}, explanation: '', points: 10, position: questions.length + 1,
    };
    onChangeQuestions([...questions, question]);
  };
  const patchQuestion = (id: string, patch: Partial<AnyQuestion>) =>
    onChangeQuestions(questions.map((question) => question.id === id ? { ...question, ...patch } : question));
  const setOptions = (questionId: string, next: RevisionOption[]) => onChangeOptions([
    ...options.filter((option) => option.question_id !== questionId), ...next,
  ]);

  return (
    <View style={styles.stack}>
      <Text variant="label">Sorular</Text>
      {questions.map((question, index) => {
        const isSupported = question.type === 'single' || question.type === 'multiple' || question.type === 'boolean' || question.type === 'fill';
        const accepted = Array.isArray(question.payload_json.accepted)
          ? question.payload_json.accepted.filter((item): item is string => typeof item === 'string').join('\n') : '';
        return (
          <Card key={question.id} style={styles.stack}>
            <View style={styles.rowBetween}>
              <Text variant="caption" tone="secondary">{`Soru ${index + 1}`}</Text>
              <View style={styles.row}>
                <IconButton name="chevron-up" accessibilityLabel="Soruyu yukarı taşı" disabled={disabled || index === 0}
                  onPress={() => onChangeQuestions(move(questions, index, -1))} />
                <IconButton name="chevron-down" accessibilityLabel="Soruyu aşağı taşı"
                  disabled={disabled || index === questions.length - 1}
                  onPress={() => onChangeQuestions(move(questions, index, 1))} />
                <IconButton name="trash-outline" accessibilityLabel="Soruyu kaldır" disabled={disabled}
                  onPress={() => {
                    onChangeQuestions(questions.filter((item) => item.id !== question.id));
                    onChangeOptions(options.filter((option) => option.question_id !== question.id));
                  }} />
              </View>
            </View>
            <TextField label="Soru metni" multiline value={question.prompt} editable={!disabled}
              onChangeText={(prompt) => patchQuestion(question.id, { prompt })} />
            <Segment
              options={[
                { value: 'single', label: 'Tek seçim' },
                { value: 'multiple', label: 'Çok seçim' },
                { value: 'boolean', label: 'Doğru/Yanlış' },
                { value: 'fill', label: 'Boşluk' },
              ]}
              value={isSupported ? question.type as 'single' | 'multiple' | 'boolean' | 'fill' : 'single'}
              onChange={(type) => {
                if (disabled) return;
                if (type === 'fill') setOptions(question.id, []);
                patchQuestion(question.id, { type });
              }}
            />
            {!isSupported && (
              <Text variant="caption" tone="secondary">
                {`${question.type} tipi burada salt okunur; metin ve puan düzenlenebilir.`}
              </Text>
            )}
            <View style={styles.row}>
              <View style={styles.flex}>
                <TextField label="Puan" keyboardType="numeric" value={String(question.points)} editable={!disabled}
                  onChangeText={(value) => patchQuestion(question.id, { points: Math.max(1, Number.parseInt(value, 10) || 1) })} />
              </View>
              <View style={styles.flex}>
                <TextField label="Açıklama" value={question.explanation ?? ''} editable={!disabled}
                  onChangeText={(explanation) => patchQuestion(question.id, { explanation })} />
              </View>
            </View>
            {question.type === 'fill' ? (
              <TextField label="Kabul edilen cevaplar (her satır bir cevap)" multiline value={accepted} editable={!disabled}
                onChangeText={(value) => patchQuestion(question.id, {
                  payload_json: { ...question.payload_json, accepted: parseLines(value) },
                })} />
            ) : (
              <View style={styles.stack}>
                {optionsOf(question.id).map((option) => (
                  <View key={option.id} style={styles.row}>
                    <View style={styles.flex}>
                      <TextField label="Seçenek" value={option.label} editable={!disabled}
                        onChangeText={(label) => setOptions(question.id, optionsOf(question.id).map((item) =>
                          item.id === option.id ? { ...item, label } : item))} />
                    </View>
                    <Chip label={option.is_correct ? 'Doğru' : 'Yanlış'} selected={option.is_correct} disabled={disabled}
                      onPress={() => setOptions(question.id, optionsOf(question.id).map((item) => {
                        const isCorrect = item.id === option.id ? !option.is_correct
                          : question.type === 'multiple' ? item.is_correct : false;
                        return item.id === option.id || question.type !== 'multiple' ? { ...item, is_correct: isCorrect } : item;
                      }))} />
                    <IconButton name="trash-outline" accessibilityLabel="Seçeneği kaldır" disabled={disabled}
                      onPress={() => setOptions(question.id, optionsOf(question.id).filter((item) => item.id !== option.id))} />
                  </View>
                ))}
                <Button label="Seçenek ekle" variant="secondary" disabled={disabled}
                  onPress={() => {
                    const current = optionsOf(question.id);
                    setOptions(question.id, [...current, {
                      id: `option-${randomUUID()}`, question_id: question.id,
                      label: `Seçenek ${current.length + 1}`,
                      is_correct: question.type === 'boolean' ? current.length === 0 : false,
                      match_key: null, position: current.length + 1,
                    }]);
                  }} />
              </View>
            )}
          </Card>
        );
      })}
      <Button label="Soru ekle" variant="secondary" leadingIcon="add" disabled={disabled} onPress={addQuestion} />
    </View>
  );
}

function ProjectsEditor({ snapshot, disabled, update }: Omit<EditorProps, 'onChange'> & { update: (patch: Partial<CourseRevisionSnapshot>) => void }) {
  const addProject = () => {
    const id = `proj-${randomUUID()}`;
    const project: RevisionProject = {
      id, course_id: snapshot.course.id, slug: id, title: 'Yeni mini proje', description: '',
      level: 'beginner', estimated_minutes: 30, goals_json: [], requirements_json: [],
      steps_json: [], starter_code: '', starter_language: 'python', hints_json: [],
      expected_output: '', solution_code: '', solution_language: 'python', checklist_json: [], published: true,
    };
    update({ projects: [...snapshot.projects, project] });
  };
  return (
    <View style={styles.stack}>
      {snapshot.projects.map((project) => (
        <Card key={project.id} style={styles.stack}>
          <View style={styles.rowBetween}>
            <Text variant="label">Mini proje</Text>
            <IconButton name="trash-outline" accessibilityLabel="Mini projeyi kaldır" disabled={disabled}
              onPress={() => update({ projects: snapshot.projects.filter((item) => item.id !== project.id) })} />
          </View>
          <TextField label="Proje adı" value={project.title} editable={!disabled}
            onChangeText={(title) => update({ projects: snapshot.projects.map((item) => item.id === project.id ? { ...item, title } : item) })} />
          <TextField label="Açıklama" multiline value={project.description} editable={!disabled}
            onChangeText={(description) => update({ projects: snapshot.projects.map((item) => item.id === project.id ? { ...item, description } : item) })} />
          <TextField label="Gereksinimler (her satır bir madde)" multiline
            value={linesOf(project.requirements_json)} editable={!disabled}
            onChangeText={(value) => update({ projects: snapshot.projects.map((item) => item.id === project.id
              ? { ...item, requirements_json: parseLines(value) } : item) })} />
          <TextField label="Başarı kriterleri (her satır bir madde)" multiline
            value={linesOf(project.checklist_json)} editable={!disabled}
            onChangeText={(value) => update({ projects: snapshot.projects.map((item) => item.id === project.id
              ? { ...item, checklist_json: parseLines(value) } : item) })} />
        </Card>
      ))}
      <Button label="Mini proje ekle" variant="secondary" leadingIcon="add" disabled={disabled}
        onPress={addProject} testID="revision-add-project" />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACING.md },
  compactTabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    padding: SPACING.xs,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.control,
  },
  compactTab: {
    flexBasis: '48%',
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
    borderWidth: BORDER_WIDTH.thin,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  flex: { flex: 1 },
  lessonRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: SPACING.sm },
  lessonRowCompact: { flexDirection: 'column', alignItems: 'stretch' },
  lessonTitleCompact: { width: '100%', flexShrink: 1 },
  lessonActionsCompact: { alignSelf: 'flex-end' },
});
