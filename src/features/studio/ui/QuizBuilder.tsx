import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  StudioQuizQuestionDetail,
  StudioQuizQuestionInput,
} from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { useWindowSizeClass } from '@/design-system/layout';
import {
  Badge,
  Button,
  Card,
  Chip,
  Dialog,
  IconButton,
  Segment,
  Skeleton,
  Switch,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import {
  STUDIO_MULTILINE_WRAPPER,
  StudioSectionHeader,
  StudioStatusBanner,
  StudioSubCard,
} from '@/features/studio/ui/StudioPrimitives';

type AdminType = StudioQuizQuestionInput['type'];

interface RegionDraft {
  readonly key: string;
  label: string;
  shape: 'rect' | 'circle';
  x: string;
  y: string;
  w: string;
  h: string;
  isCorrect: boolean;
}

interface QuestionDraft {
  readonly key: string;
  type: AdminType;
  prompt: string;
  points: string;
  explanation: string;
  optionLines: string;
  correctIndexes: readonly number[];
  acceptedLines: string;
  caseSensitive: boolean;
  pairs: readonly { readonly key: string; left: string; right: string }[];
  imageUrl: string;
  imageAlt: string;
  regions: readonly RegionDraft[];
}

const TYPE_OPTIONS: readonly { value: AdminType; label: string }[] = [
  { value: 'single', label: 'Tek' },
  { value: 'multiple', label: 'Çok' },
  { value: 'boolean', label: 'D/Y' },
  { value: 'fill', label: 'Boşluk' },
  { value: 'ordering', label: 'Sıra' },
  { value: 'matching', label: 'Eşle' },
  { value: 'image', label: 'Görsel' },
];

let draftKeySeed = 0;
function nextKey(prefix: string): string {
  draftKeySeed += 1;
  return `${prefix}-${draftKeySeed}`;
}

function emptyQuestion(type: AdminType = 'single'): QuestionDraft {
  return {
    key: nextKey('q'),
    type,
    prompt: '',
    points: '1',
    explanation: '',
    optionLines: type === 'boolean' ? 'Doğru\nYanlış' : '',
    correctIndexes: type === 'boolean' ? [0] : [],
    acceptedLines: '',
    caseSensitive: false,
    pairs: [
      { key: nextKey('p'), left: '', right: '' },
      { key: nextKey('p'), left: '', right: '' },
    ],
    imageUrl: '',
    imageAlt: '',
    regions: [
      { key: nextKey('r'), label: '', shape: 'rect', x: '0.1', y: '0.1', w: '0.3', h: '0.3', isCorrect: true },
    ],
  };
}

function lines(value: string): string[] {
  return value.split('\n').map((line) => line.trim()).filter(Boolean);
}

function toNumber(value: string): number {
  return Number(value.replace(',', '.'));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function draftFromDetail(entry: StudioQuizQuestionDetail): QuestionDraft {
  const type = (TYPE_OPTIONS.some((option) => option.value === entry.type) ? entry.type : 'single') as AdminType;
  const payload = entry.payload;
  const payloadRegions = Array.isArray(payload.regions) ? payload.regions.filter(isRecord) : [];
  const orderedOptions = type === 'ordering'
    ? [...entry.options].sort((a, b) => Number(a.matchKey) - Number(b.matchKey))
    : entry.options;
  return {
    key: nextKey('q'),
    type,
    prompt: entry.prompt,
    points: String(entry.points),
    explanation: entry.explanation,
    optionLines: orderedOptions.map((option) => option.label).join('\n'),
    correctIndexes: entry.options.map((option, index) => (option.isCorrect ? index : -1)).filter((index) => index >= 0),
    acceptedLines: type === 'fill' ? entry.options.filter((option) => option.isCorrect).map((option) => option.label).join('\n') : '',
    caseSensitive: payload.caseSensitive === true,
    pairs: type === 'matching' && entry.options.length > 0
      ? entry.options.map((option) => ({ key: nextKey('p'), left: option.label, right: option.matchKey ?? '' }))
      : [
          { key: nextKey('p'), left: '', right: '' },
          { key: nextKey('p'), left: '', right: '' },
        ],
    imageUrl: typeof payload.imageUrl === 'string' ? payload.imageUrl : '',
    imageAlt: typeof payload.imageAlt === 'string' ? payload.imageAlt : '',
    regions: payloadRegions.length > 0
      ? payloadRegions.map((region) => {
          const regionId = typeof region.regionId === 'string' ? region.regionId : nextKey('r');
          return {
            key: regionId,
            label: typeof region.label === 'string' ? region.label : '',
            shape: region.shape === 'circle' ? ('circle' as const) : ('rect' as const),
            x: String(typeof region.xNorm === 'number' ? region.xNorm : 0.1),
            y: String(typeof region.yNorm === 'number' ? region.yNorm : 0.1),
            w: String(typeof region.widthNorm === 'number' ? region.widthNorm : 0.2),
            h: String(typeof region.heightNorm === 'number' ? region.heightNorm : 0.2),
            isCorrect: entry.options.some((option) => option.isCorrect && option.matchKey === regionId),
          };
        })
      : [{ key: nextKey('r'), label: '', shape: 'rect', x: '0.1', y: '0.1', w: '0.3', h: '0.3', isCorrect: true }],
  };
}

/** Admin quiz builder for all seven graded question types. */
export function QuizBuilder({
  repo,
  lessonId,
  courseId,
  mode = 'lesson',
  initialTitle,
  onSaved,
}: {
  readonly repo: StudioAdminRepository;
  readonly lessonId?: string;
  readonly courseId?: string;
  readonly mode?: 'lesson' | 'final';
  readonly initialTitle: string;
  readonly onSaved: () => void | Promise<void>;
}) {
  const { isNarrow } = useWindowSizeClass();
  const isFinal = mode === 'final';
  const [title, setTitle] = useState(initialTitle);
  const [passPercent, setPassPercent] = useState('70');
  const [passPercentError, setPassPercentError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<readonly QuestionDraft[]>([emptyQuestion()]);
  const [message, setMessage] = useState<string | null>(null);
  const [messageTone, setMessageTone] = useState<'info' | 'success' | 'danger'>('info');
  const [busy, setBusy] = useState(false);
  const [loadingExisting, setLoadingExisting] = useState(true);
  const [description, setDescription] = useState('');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState('');
  const [published, setPublished] = useState(false);
  const [finalId, setFinalId] = useState<string | null>(null);
  const [deleteQuestionTarget, setDeleteQuestionTarget] = useState<{ key: string; index: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (isFinal) {
        if (!courseId) {
          setLoadingExisting(false);
          return;
        }
        const list = await repo.listCourseFinals();
        if (cancelled) return;
        const summary = list.ok ? list.data.find((item) => item.courseId === courseId) : null;
        if (summary) {
          setFinalId(summary.id);
          setTitle(summary.title);
          setPassPercent(String(summary.passPercent));
          setDescription(summary.description ?? '');
          setTimeLimitMinutes(summary.timeLimitSeconds ? String(Math.round(summary.timeLimitSeconds / 60)) : '');
          setPublished(summary.published);
          const detail = await repo.getFinalEditor(summary.id);
          if (!cancelled && detail.ok) {
            if (detail.data.questions.length > 0) setQuestions(detail.data.questions.map(draftFromDetail));
            setPublished(detail.data.final.published);
          }
        }
        if (!cancelled) setLoadingExisting(false);
        return;
      }
      if (!lessonId) {
        setLoadingExisting(false);
        return;
      }
      const result = await repo.getQuizQuestions(lessonId);
      if (cancelled) return;
      if (result.ok) {
        if (result.data.quiz) {
          setTitle(result.data.quiz.title);
          setPassPercent(String(result.data.quiz.passPercent));
        }
        if (result.data.questions.length > 0) setQuestions(result.data.questions.map(draftFromDetail));
      }
      setLoadingExisting(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [repo, lessonId, courseId, isFinal]);

  const patch = (key: string, next: Partial<QuestionDraft>) => {
    setQuestions((previous) => previous.map((question) => (question.key === key ? { ...question, ...next } : question)));
  };

  const toggleCorrect = (question: QuestionDraft, index: number) => {
    if (question.type === 'multiple') {
      const set = new Set(question.correctIndexes);
      if (set.has(index)) set.delete(index);
      else set.add(index);
      patch(question.key, { correctIndexes: [...set].sort((a, b) => a - b) });
      return;
    }
    patch(question.key, { correctIndexes: [index] });
  };

  const buildPayload = (): StudioQuizQuestionInput[] =>
    questions.map((question) => {
      const base = {
        type: question.type,
        prompt: question.prompt.trim(),
        points: Number.parseInt(question.points, 10) || 1,
        explanation: question.explanation.trim(),
      };
      switch (question.type) {
        case 'single':
        case 'boolean':
        case 'multiple':
          return { ...base, options: lines(question.optionLines), correctIndexes: question.correctIndexes };
        case 'ordering':
          return { ...base, options: lines(question.optionLines) };
        case 'fill':
          return { ...base, accepted: lines(question.acceptedLines), caseSensitive: question.caseSensitive };
        case 'matching':
          return {
            ...base,
            pairs: question.pairs
              .map((pair) => ({ left: pair.left.trim(), right: pair.right.trim() }))
              .filter((pair) => pair.left && pair.right),
          };
        case 'image':
          return {
            ...base,
            imageUrl: question.imageUrl.trim(),
            imageAlt: question.imageAlt.trim(),
            regions: question.regions.map((region) => ({
              regionId: region.key,
              label: region.label.trim(),
              shape: region.shape,
              xNorm: toNumber(region.x),
              yNorm: toNumber(region.y),
              widthNorm: toNumber(region.w),
              heightNorm: toNumber(region.h),
              isCorrect: region.isCorrect,
            })),
          };
        default:
          return base as StudioQuizQuestionInput;
      }
    });

  const save = async () => {
    if (busy) return;
    const trimmedPass = passPercent.trim();
    const parsedPass = Number(trimmedPass);
    if (!/^\d+$/.test(trimmedPass) || !Number.isInteger(parsedPass) || parsedPass > 100) {
      setPassPercentError('0 ile 100 arasında bir tam sayı girin.');
      return;
    }
    setPassPercentError(null);
    const payload = buildPayload();
    if (payload.some((question) => !question.prompt)) {
      setMessage('Her soru için bir metin girin.');
      setMessageTone('danger');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      if (isFinal) {
        if (!courseId) {
          setMessage('Final kaydetmek için kurs bilgisi gerekli.');
          setMessageTone('danger');
          return;
        }
        const minutes = Number.parseInt(timeLimitMinutes, 10);
        const result = await repo.saveFinal({
          courseId,
          title: title.trim() || 'Kurs Final Sınavı',
          description: description.trim() || null,
          passPercent: parsedPass,
          timeLimitSeconds: Number.isFinite(minutes) && minutes > 0 ? Math.min(28800, Math.max(60, minutes * 60)) : null,
          questions: payload,
        });
        if (!result.ok) {
          setMessage(result.error.safeMessage);
          setMessageTone('danger');
          return;
        }
        setFinalId(result.data.finalId);
        setMessage(`Final kaydedildi: ${result.data.questionCount} soru. Yayınlamayı unutmayın.`);
        setMessageTone('success');
        await onSaved();
        return;
      }
      if (!lessonId) {
        setMessage('Sınav kaydetmek için ders bilgisi gerekli.');
        setMessageTone('danger');
        return;
      }
      const result = await repo.saveQuizQuestions({
        lessonId,
        title: title.trim() || 'Değerlendirme Sınavı',
        passPercent: parsedPass,
        questions: payload,
      });
      if (!result.ok) {
        setMessage(result.error.safeMessage);
        setMessageTone('danger');
        return;
      }
      setMessage(`Sınav kaydedildi: ${result.data.questionCount} soru.`);
      setMessageTone('success');
      await onSaved();
    } finally {
      setBusy(false);
    }
  };

  const toggleFinalPublished = async () => {
    if (!finalId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await repo.setFinalPublished(finalId, !published);
      if (!result.ok) {
        setMessage(result.error.safeMessage);
        setMessageTone('danger');
        return;
      }
      setPublished((value) => !value);
      setMessage(!published ? 'Final yayınlandı.' : 'Final yayından kaldırıldı.');
      setMessageTone('success');
      await onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card testID="studio-quiz-builder" style={styles.card}>
      <StudioSectionHeader
        title={isFinal ? 'Final Değerlendirmesi' : 'Ders Sınavı Editörü'}
        subtitle="Yedi soru tipi desteklenir; yanıt anahtarı yalnızca sunucuda değerlendirilir."
        trailing={<Badge label={`${questions.length} soru`} tone="neutral" />}
      />

      {loadingExisting ? (
        <View style={styles.stack}>
          <Skeleton height={48} />
          <Skeleton height={120} />
        </View>
      ) : (
        <View style={styles.stack}>
          <TextField label={isFinal ? 'Final başlığı' : 'Sınav başlığı'} value={title} onChangeText={setTitle} />
          {isFinal ? (
            <>
              <TextField
                label="Açıklama (öğrenciye gösterilir)"
                value={description}
                onChangeText={setDescription}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
              />
              <TextField
                label="Süre (dakika, boş = süresiz)"
                value={timeLimitMinutes}
                onChangeText={setTimeLimitMinutes}
                keyboardType="number-pad"
                maxLength={4}
              />
            </>
          ) : null}
          <TextField
            label="Geçme notu (%)"
            value={passPercent}
            onChangeText={(value) => {
              setPassPercent(value);
              if (passPercentError) setPassPercentError(null);
            }}
            keyboardType="number-pad"
            maxLength={3}
            error={passPercentError}
            helperText="0 ile 100 arasında geçme barajı"
          />

          {questions.map((question, index) => (
            <StudioSubCard key={question.key} style={styles.questionCard} testID={`studio-question-${index}`}>
              <View style={styles.stack}>
                <View style={styles.rowBetween}>
                  <Text variant="label">Soru {index + 1}</Text>
                  {questions.length > 1 ? (
                    <IconButton
                      name="trash-outline"
                      variant="surface"
                      accessibilityLabel={`Soru ${index + 1} sil`}
                      onPress={() => setDeleteQuestionTarget({ key: question.key, index })}
                    />
                  ) : null}
                </View>
                <Segment
                  options={TYPE_OPTIONS}
                  value={question.type}
                  onChange={(type) =>
                    patch(question.key, {
                      type,
                      optionLines: type === 'boolean' ? 'Doğru\nYanlış' : question.optionLines,
                      correctIndexes: type === 'boolean' ? [0] : [],
                    })
                  }
                />
                <TextField
                  label="Soru metni"
                  value={question.prompt}
                  onChangeText={(prompt) => patch(question.key, { prompt })}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                  inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
                />
                <TextField
                  label="Puan"
                  value={question.points}
                  onChangeText={(points) => patch(question.key, { points })}
                  keyboardType="number-pad"
                  maxLength={3}
                />

                {question.type === 'single' || question.type === 'multiple' || question.type === 'boolean' || question.type === 'ordering' ? (
                  <>
                    <TextField
                      label={
                        question.type === 'ordering'
                          ? 'Seçenekler (doğru sırayla, her satır bir öğe)'
                          : 'Seçenekler (her satır bir seçenek)'
                      }
                      value={question.optionLines}
                      onChangeText={(optionLines) => patch(question.key, { optionLines })}
                      multiline
                      numberOfLines={4}
                      textAlignVertical="top"
                      inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
                    />
                    {question.type !== 'ordering' ? (
                      <View style={styles.chipRow}>
                        {lines(question.optionLines).map((option, optionIndex) => {
                          const selected = question.correctIndexes.includes(optionIndex);
                          return (
                            <Chip
                              key={`${question.key}-opt-${optionIndex}`}
                              label={`${optionIndex + 1}. ${option}`}
                              selected={selected}
                              onPress={() => toggleCorrect(question, optionIndex)}
                            />
                          );
                        })}
                      </View>
                    ) : null}
                  </>
                ) : null}

                {question.type === 'fill' ? (
                  <>
                    <TextField
                      label="Kabul edilen cevaplar (her satır bir cevap)"
                      value={question.acceptedLines}
                      onChangeText={(acceptedLines) => patch(question.key, { acceptedLines })}
                      multiline
                      numberOfLines={3}
                      textAlignVertical="top"
                      inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
                    />
                    <Switch
                      label="Büyük/küçük harfe duyarlı"
                      value={question.caseSensitive}
                      onValueChange={(caseSensitive) => patch(question.key, { caseSensitive })}
                    />
                  </>
                ) : null}

                {question.type === 'matching' ? (
                  <View style={styles.stack}>
                    <Text variant="caption" tone="secondary">
                      Eşleştirme çiftleri (sol → sağ)
                    </Text>
                    {question.pairs.map((pair, pairIndex) => (
                      <View key={pair.key} style={[styles.pairRow, isNarrow ? styles.pairRowStacked : null]}>
                        <TextField
                          label={`Sol ${pairIndex + 1}`}
                          value={pair.left}
                          onChangeText={(left) =>
                            patch(question.key, {
                              pairs: question.pairs.map((entry) => (entry.key === pair.key ? { ...entry, left } : entry)),
                            })
                          }
                          containerStyle={isNarrow ? undefined : styles.flex1}
                        />
                        <TextField
                          label={`Sağ ${pairIndex + 1}`}
                          value={pair.right}
                          onChangeText={(right) =>
                            patch(question.key, {
                              pairs: question.pairs.map((entry) => (entry.key === pair.key ? { ...entry, right } : entry)),
                            })
                          }
                          containerStyle={isNarrow ? undefined : styles.flex1}
                        />
                        {question.pairs.length > 2 ? (
                          <IconButton
                            name="remove-circle-outline"
                            variant="surface"
                            accessibilityLabel={`${pairIndex + 1}. çifti sil`}
                            onPress={() =>
                              patch(question.key, {
                                pairs: question.pairs.filter((entry) => entry.key !== pair.key),
                              })
                            }
                          />
                        ) : null}
                      </View>
                    ))}
                    <Button
                      label="Çift Ekle"
                      variant="secondary"
                      size="md"
                      onPress={() =>
                        patch(question.key, {
                          pairs: [...question.pairs, { key: nextKey('p'), left: '', right: '' }],
                        })
                      }
                    />
                  </View>
                ) : null}

                {question.type === 'image' ? (
                  <View style={styles.stack}>
                    <TextField
                      label="Görsel URL"
                      value={question.imageUrl}
                      onChangeText={(imageUrl) => patch(question.key, { imageUrl })}
                      autoCapitalize="none"
                    />
                    <TextField
                      label="Görsel açıklaması"
                      value={question.imageAlt}
                      onChangeText={(imageAlt) => patch(question.key, { imageAlt })}
                    />
                    <Text variant="caption" tone="secondary">
                      Bölgeler: x, y, genişlik, yükseklik 0–1 aralığında normalleştirilmiş değerlerdir.
                    </Text>
                    {question.regions.map((region, regionIndex) => (
                      <StudioSubCard key={region.key} style={styles.regionCard}>
                        <View style={styles.stack}>
                          <TextField
                            label={`Bölge ${regionIndex + 1} etiketi`}
                            value={region.label}
                            onChangeText={(label) =>
                              patch(question.key, {
                                regions: question.regions.map((entry) => (entry.key === region.key ? { ...entry, label } : entry)),
                              })
                            }
                          />
                          <Switch
                            label="Doğru bölge"
                            value={region.isCorrect}
                            onValueChange={(isCorrect) =>
                              patch(question.key, {
                                regions: question.regions.map((entry) => ({
                                  ...entry,
                                  isCorrect: entry.key === region.key ? isCorrect : false,
                                })),
                              })
                            }
                          />
                          <View style={styles.regionGrid}>
                            {(['x', 'y', 'w', 'h'] as const).map((field) => (
                              <TextField
                                key={`${region.key}-${field}`}
                                label={field.toUpperCase()}
                                value={region[field]}
                                onChangeText={(value) =>
                                  patch(question.key, {
                                    regions: question.regions.map((entry) =>
                                      entry.key === region.key ? { ...entry, [field]: value } : entry,
                                    ),
                                  })
                                }
                                keyboardType="decimal-pad"
                                containerStyle={isNarrow ? styles.half : styles.quarter}
                              />
                            ))}
                          </View>
                          {question.regions.length > 1 ? (
                            <Button
                              label="Bölgeyi Sil"
                              variant="ghost"
                              size="md"
                              onPress={() =>
                                patch(question.key, {
                                  regions: question.regions.filter((entry) => entry.key !== region.key),
                                })
                              }
                            />
                          ) : null}
                        </View>
                      </StudioSubCard>
                    ))}
                    <Button
                      label="Bölge Ekle"
                      variant="secondary"
                      size="md"
                      onPress={() =>
                        patch(question.key, {
                          regions: [
                            ...question.regions.map((region) => ({ ...region, isCorrect: false })),
                            {
                              key: nextKey('r'),
                              label: '',
                              shape: 'rect',
                              x: '0.1',
                              y: '0.1',
                              w: '0.2',
                              h: '0.2',
                              isCorrect: question.regions.every((region) => !region.isCorrect),
                            },
                          ],
                        })
                      }
                    />
                  </View>
                ) : null}

                <TextField
                  label="Açıklama (gönderim sonrası gösterilir)"
                  value={question.explanation}
                  onChangeText={(explanation) => patch(question.key, { explanation })}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                  inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
                />
              </View>
            </StudioSubCard>
          ))}

          <Button
            label="Soru Ekle"
            variant="secondary"
            size="md"
            leadingIcon="add-circle-outline"
            onPress={() => setQuestions((previous) => [...previous, emptyQuestion()])}
          />

          {message ? <StudioStatusBanner message={message} tone={messageTone} /> : null}
          {isFinal && finalId ? (
            <Switch
              label={published ? 'Final yayında' : 'Final yayında değil'}
              value={published}
              onValueChange={() => void toggleFinalPublished()}
            />
          ) : null}
          <Button
            label={isFinal ? 'Finali Kaydet' : 'Sınavı Kaydet'}
            variant="primary"
            size="lg"
            fullWidth
            loading={busy}
            disabled={busy}
            onPress={() => void save()}
            testID={isFinal ? 'studio-final-save' : 'studio-quiz-save'}
          />
        </View>
      )}

      <Dialog
        visible={deleteQuestionTarget !== null}
        title="Soruyu Sil"
        message={
          deleteQuestionTarget
            ? `Soru ${deleteQuestionTarget.index + 1} sınav taslağından kaldırılacak. Devam edilsin mi?`
            : ''
        }
        confirmLabel="Sil"
        destructive
        onConfirm={() => {
          const target = deleteQuestionTarget;
          setDeleteQuestionTarget(null);
          if (target) {
            setQuestions((previous) => previous.filter((entry) => entry.key !== target.key));
          }
        }}
        onCancel={() => setDeleteQuestionTarget(null)}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: SPACING.md },
  stack: { gap: SPACING.sm },
  questionCard: { gap: SPACING.sm },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  pairRow: { flexDirection: 'row', alignItems: 'flex-end', gap: SPACING.sm },
  pairRowStacked: { flexDirection: 'column', alignItems: 'stretch' },
  regionCard: { padding: SPACING.md },
  regionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  quarter: { flex: 1, minWidth: 68 },
  half: { flexBasis: '47%', flexGrow: 1 },
  flex1: { flex: 1, minWidth: 0 },
});
