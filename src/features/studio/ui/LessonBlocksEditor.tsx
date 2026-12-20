import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { StudioLessonBlock } from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { sanitizeLessonBlocks } from '@/features/learning/domain/lessonContent';
import { LessonBlockRenderer } from '@/features/learning/ui/LessonBlockRenderer';
import { LessonVideoField } from '@/features/media/ui/LessonVideoField';
import {
  Badge,
  Button,
  Card,
  Chip,
  Dialog,
  ErrorState,
  IconButton,
  Skeleton,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useAuthGate } from '@/providers/AuthGateContext';
import {
  STUDIO_MULTILINE_WRAPPER,
  StudioSectionHeader,
  StudioStatusBanner,
  StudioSubCard,
} from '@/features/studio/ui/StudioPrimitives';

type BlockType =
  | 'heading' | 'paragraph' | 'markdown' | 'callout' | 'key_concept' | 'warning' | 'quote'
  | 'bullets' | 'steps' | 'flashcards' | 'code' | 'image' | 'video' | 'youtube' | 'resource'
  | 'table' | 'expandable' | 'term' | 'quiz_link' | 'knowledge_check' | 'predict' | 'summary'
  | 'references' | 'comparison' | 'practice';

const BLOCK_TYPES: readonly { type: BlockType; label: string }[] = [
  { type: 'heading', label: 'Başlık' },
  { type: 'paragraph', label: 'Paragraf' },
  { type: 'markdown', label: 'Markdown metin' },
  { type: 'callout', label: 'Bilgi' },
  { type: 'key_concept', label: 'Anahtar kavram' },
  { type: 'warning', label: 'Uyarı' },
  { type: 'quote', label: 'Alıntı' },
  { type: 'bullets', label: 'Liste' },
  { type: 'steps', label: 'Adımlar' },
  { type: 'flashcards', label: 'Kart' },
  { type: 'code', label: 'Kod' },
  { type: 'image', label: 'Görsel' },
  { type: 'video', label: 'Video' },
  { type: 'youtube', label: 'YouTube' },
  { type: 'resource', label: 'Materyal' },
  { type: 'table', label: 'Tablo' },
  { type: 'comparison', label: 'Karşılaştırma' },
  { type: 'expandable', label: 'Açılır' },
  { type: 'term', label: 'Terim' },
  { type: 'quiz_link', label: 'Sınav bağlantısı' },
  { type: 'knowledge_check', label: 'Bilgi kontrolü' },
  { type: 'predict', label: 'Çıktı tahmini' },
  { type: 'summary', label: 'Özet' },
  { type: 'references', label: 'Kaynaklar' },
  { type: 'practice', label: 'Uygulama görevi' },
];

const BLOCK_LABELS = new Map(BLOCK_TYPES.map((item) => [item.type, item.label]));
const EMPTY_BLOCKS: StudioLessonBlock[] = [];

const DEFAULT_PAYLOADS: Record<string, Record<string, unknown>> = {
  heading: { level: 2, text: '' },
  paragraph: { text: '' },
  markdown: { text: '' },
  callout: { title: '', text: '' },
  key_concept: { title: '', text: '' },
  warning: { title: '', text: '' },
  quote: { text: '', author: '' },
  bullets: { points: [] },
  steps: { steps: [] },
  flashcards: { cards: [] },
  code: { language: 'python', code: '', filename: null },
  image: { src: '', alt: '', caption: null },
  video: { provider: 'native', videoId: null, uri: '', caption: '' },
  youtube: { videoId: '', title: 'Video ders' },
  resource: { title: '', uri: '', description: null },
  table: { headers: [], rows: [], caption: null },
  comparison: { leftTitle: '', rightTitle: '', rows: [] },
  expandable: { title: '', text: '' },
  term: { term: '', definition: '' },
  quiz_link: { quizId: '', title: '' },
  knowledge_check: { question: '', options: [], explanation: '' },
  predict: { code: '', language: 'python', expectedOutput: '', explanation: '' },
  summary: { points: [] },
  references: { items: [] },
  practice: { objective: '', requirements: [], deliverables: [] },
};

function stringValue(payload: Readonly<Record<string, unknown>>, key: string): string {
  const value = payload[key];
  return typeof value === 'string' ? value : '';
}

function linesValue(value: unknown): string {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').join('\n') : '';
}

function toLines(value: string): string[] {
  return value.split('\n').map((line) => line.trim()).filter(Boolean);
}

function recordsValue(value: unknown, fields: readonly string[]): string {
  if (!Array.isArray(value)) return '';
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      const record = item as Record<string, unknown>;
      return fields.map((field) => String(record[field] ?? '')).join(' | ');
    })
    .filter(Boolean)
    .join('\n');
}

function parseRecords(
  value: string,
  factory: (cells: string[]) => Record<string, unknown> | null,
): Record<string, unknown>[] {
  return toLines(value)
    .map((line) => factory(line.split('|').map((cell) => cell.trim())))
    .filter((item): item is Record<string, unknown> => item !== null);
}

function optionsValue(options: unknown): string {
  return recordsValue(options, ['label', 'correct']);
}

function parseOptions(value: string): Record<string, unknown>[] {
  return parseRecords(value, (cells) => {
    const [label = '', flag = ''] = cells;
    if (!label) return null;
    return { label, correct: /^(d|doğru|true|1|evet)$/i.test(flag) };
  });
}

/** Typed, block-based lesson content editor sharing the learner renderer for preview. */
export function LessonBlocksEditor({ repo, lessonId, courseId }: { repo: StudioAdminRepository; lessonId: string; courseId: string }) {
  const queryClient = useQueryClient();
  const { session } = useAuthGate();
  const accountId = session?.user.id ?? 'anonymous';
  const editorKey = ['account', accountId, 'studio', 'lesson-editor', lessonId];
  const query = useQuery({
    queryKey: editorKey,
    queryFn: async () => {
      const result = await repo.getLessonEditor(lessonId);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const [draft, setDraft] = useState<StudioLessonBlock[] | null>(null);
  const baseVersion = useRef<number | undefined>(undefined);
  const [message, setMessage] = useState<string | null>(null);
  const [messageTone, setMessageTone] = useState<'info' | 'success' | 'danger'>('info');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [confirmRemoveIndex, setConfirmRemoveIndex] = useState<number | null>(null);

  const blocks = draft ?? query.data?.blocks ?? EMPTY_BLOCKS;
  const dirty = draft !== null;

  const editDraft = (edit: (blocks: readonly StudioLessonBlock[]) => StudioLessonBlock[]) => {
    if (!draft) baseVersion.current = query.data?.blocksVersion;
    setDraft((previous) => edit(previous ?? query.data?.blocks ?? []));
  };

  const update = (index: number, patch: Record<string, unknown>) => {
    editDraft((base) => {
      return base.map((block, blockIndex) =>
        blockIndex === index ? { ...block, payload: { ...block.payload, ...patch } } : block,
      );
    });
  };

  const move = (index: number, direction: -1 | 1) => {
    editDraft((original) => {
      const base = [...original];
      const next = index + direction;
      if (next < 0 || next >= base.length) return base;
      [base[index], base[next]] = [base[next]!, base[index]!];
      return base;
    });
  };

  const remove = (index: number) => {
    editDraft((base) => {
      return base.filter((_, blockIndex) => blockIndex !== index);
    });
  };

  const add = (type: BlockType) => {
    editDraft((base) => [
      ...base,
      { type, payload: { ...DEFAULT_PAYLOADS[type] } },
    ]);
  };

  const save = async () => {
    if (busy || !draft) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await repo.saveLessonBlocks(lessonId, draft, baseVersion.current);
      if (!result.ok) {
        setMessage(result.error.safeMessage);
        setMessageTone('danger');
        return;
      }
      setDraft(null);
      baseVersion.current = undefined;
      setMessage(`İçerik kaydedildi (${result.data.blocks} blok).`);
      setMessageTone('success');
      await queryClient.invalidateQueries({ queryKey: editorKey });
      await queryClient.invalidateQueries({ queryKey: ['account', accountId, 'studio'] });
    } finally {
      setBusy(false);
    }
  };

  const previewBlocks = useMemo(() => {
    if (!preview) return [];
    return sanitizeLessonBlocks(
      blocks.map((block, index) => ({
        id: block.id ?? `draft-${index}`,
        lessonId,
        position: index + 1,
        type: block.type,
        payload: block.payload,
      })),
    );
  }, [preview, blocks, lessonId]);

  if (query.isLoading) return <Skeleton height={160} />;
  if (query.error) {
    return (
      <ErrorState
        message={(query.error as AppError).safeMessage ?? 'İçerik editörü açılamadı.'}
        onRetry={() => void query.refetch()}
      />
    );
  }

  return (
    <Card testID="lesson-blocks-editor" style={styles.stack}>
      <StudioSectionHeader
        title="İçerik Blokları"
        trailing={
          dirty ? (
            <Badge label="Kaydedilmedi" tone="warning" />
          ) : (
            <Badge label={`${blocks.length} blok`} tone="neutral" />
          )
        }
      />

      {blocks.length === 0 ? (
        <Text variant="caption" tone="secondary">
          Henüz blok yok. Aşağıdan blok türü seçerek ekleyin.
        </Text>
      ) : null}

      {blocks.map((block, index) => (
        <StudioSubCard key={`${block.id ?? 'new'}-${index}`} style={styles.blockCard}>
          <View style={styles.rowBetween}>
            <Text variant="label" style={styles.flex1}>
              {index + 1}. {BLOCK_LABELS.get(block.type as BlockType) ?? block.type}
            </Text>
            <View style={styles.rowActions}>
              <IconButton
                name="chevron-up-outline"
                variant="surface"
                disabled={index === 0}
                accessibilityLabel="Bloğu yukarı taşı"
                onPress={() => move(index, -1)}
              />
              <IconButton
                name="chevron-down-outline"
                variant="surface"
                disabled={index === blocks.length - 1}
                accessibilityLabel="Bloğu aşağı taşı"
                onPress={() => move(index, 1)}
              />
              <IconButton
                name="trash-outline"
                variant="surface"
                accessibilityLabel="Bloğu sil"
                onPress={() => setConfirmRemoveIndex(index)}
              />
            </View>
          </View>
          {block.type === 'heading' ? (
            <>
              <TextField
                label="Başlık metni"
                value={stringValue(block.payload, 'text')}
                onChangeText={(text) => update(index, { text })}
              />
              <TextField
                label="Seviye (1-6)"
                value={String(block.payload.level ?? 2)}
                onChangeText={(level) => update(index, { level: Math.min(6, Math.max(1, Number(level) || 2)) })}
                keyboardType="number-pad"
              />
            </>
          ) : null}
          {block.type === 'paragraph' || block.type === 'markdown' ? (
            <TextField
              label="Metin"
              value={stringValue(block.payload, 'text')}
              onChangeText={(text) => update(index, { text })}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
            />
          ) : null}
          {block.type === 'callout' || block.type === 'key_concept' || block.type === 'warning' ? (
            <>
              <TextField
                label="Başlık"
                value={stringValue(block.payload, 'title')}
                onChangeText={(title) => update(index, { title })}
              />
              <TextField
                label="Metin"
                value={stringValue(block.payload, 'text')}
                onChangeText={(text) => update(index, { text })}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
            </>
          ) : null}
          {block.type === 'quote' ? (
            <>
              <TextField
                label="Alıntı"
                value={stringValue(block.payload, 'text')}
                onChangeText={(text) => update(index, { text })}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
              <TextField
                label="Kaynak kişi (opsiyonel)"
                value={stringValue(block.payload, 'author')}
                onChangeText={(author) => update(index, { author })}
              />
            </>
          ) : null}
          {block.type === 'steps' ? (
            <TextField
              label="Adımlar (Başlık | Açıklama)"
              value={recordsValue(block.payload.steps, ['title', 'description'])}
              onChangeText={(value) =>
                update(index, {
                  steps: parseRecords(value, (cells) => {
                    const [title = '', description = ''] = cells;
                    return title || description ? { title, description } : null;
                  }),
                })
              }
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
            />
          ) : null}
          {block.type === 'flashcards' ? (
            <TextField
              label="Kartlar (Ön yüz | Arka yüz)"
              value={recordsValue(block.payload.cards, ['front', 'back'])}
              onChangeText={(value) =>
                update(index, {
                  cards: parseRecords(value, (cells) => {
                    const [front = '', back = ''] = cells;
                    return front && back ? { front, back } : null;
                  }),
                })
              }
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
            />
          ) : null}
          {block.type === 'bullets' ? (
            <TextField
              label="Maddeler (her satır bir madde)"
              value={linesValue(block.payload.points)}
              onChangeText={(value) => update(index, { points: toLines(value) })}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
            />
          ) : null}
          {block.type === 'code' ? (
            <>
              <TextField
                label="Dil"
                value={stringValue(block.payload, 'language')}
                onChangeText={(language) => update(index, { language })}
                autoCapitalize="none"
              />
              <TextField
                label="Kod"
                value={stringValue(block.payload, 'code')}
                onChangeText={(code) => update(index, { code })}
                multiline
                numberOfLines={5}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
              />
            </>
          ) : null}
          {block.type === 'image' ? (
            <>
              <TextField
                label="Görsel URL"
                value={stringValue(block.payload, 'src')}
                onChangeText={(src) => update(index, { src })}
                autoCapitalize="none"
              />
              <TextField
                label="Alternatif metin"
                value={stringValue(block.payload, 'alt')}
                onChangeText={(alt) => update(index, { alt })}
              />
            </>
          ) : null}
          {block.type === 'video' ? (
            <>
              <LessonVideoField
                courseId={courseId}
                lessonId={lessonId}
                value={stringValue(block.payload, 'uri')}
                caption={stringValue(block.payload, 'caption') || null}
                onUriChange={(uri) => update(index, { uri })}
                onNotice={setMessage}
              />
              <TextField
                label="Video URL (https)"
                value={stringValue(block.payload, 'uri')}
                onChangeText={(uri) => update(index, { uri })}
                autoCapitalize="none"
              />
              <TextField
                label="Altyazı"
                value={stringValue(block.payload, 'caption')}
                onChangeText={(caption) => update(index, { caption })}
              />
            </>
          ) : null}
          {block.type === 'youtube' ? (
            <TextField
              label="YouTube bağlantısı / video ID"
              value={stringValue(block.payload, 'videoId')}
              onChangeText={(videoId) => update(index, { videoId })}
              autoCapitalize="none"
            />
          ) : null}
          {block.type === 'resource' ? (
            <>
              <TextField
                label="Materyal başlığı"
                value={stringValue(block.payload, 'title')}
                onChangeText={(title) => update(index, { title })}
              />
              <TextField
                label="Bağlantı (https)"
                value={stringValue(block.payload, 'uri')}
                onChangeText={(uri) => update(index, { uri })}
                autoCapitalize="none"
              />
            </>
          ) : null}
          {block.type === 'table' ? (
            <>
              <TextField
                label="Başlıklar (virgülle)"
                value={linesValue(block.payload.headers).replace(/\n/g, ',')}
                onChangeText={(value) =>
                  update(index, {
                    headers: value.split(',').map((item) => item.trim()).filter(Boolean),
                  })
                }
              />
              <TextField
                label="Satırlar (hücreler | ile)"
                value={
                  Array.isArray(block.payload.rows)
                    ? (block.payload.rows as unknown[])
                        .filter(Array.isArray)
                        .map((row) => (row as unknown[]).join(' | '))
                        .join('\n')
                    : ''
                }
                onChangeText={(value) =>
                  update(index, {
                    rows: toLines(value).map((line) => line.split('|').map((cell) => cell.trim())),
                  })
                }
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
              />
            </>
          ) : null}
          {block.type === 'expandable' ? (
            <>
              <TextField
                label="Başlık"
                value={stringValue(block.payload, 'title')}
                onChangeText={(title) => update(index, { title })}
              />
              <TextField
                label="Açıklama"
                value={stringValue(block.payload, 'text')}
                onChangeText={(text) => update(index, { text })}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
            </>
          ) : null}
          {block.type === 'term' ? (
            <>
              <TextField
                label="Terim"
                value={stringValue(block.payload, 'term')}
                onChangeText={(term) => update(index, { term })}
              />
              <TextField
                label="Tanım"
                value={stringValue(block.payload, 'definition')}
                onChangeText={(definition) => update(index, { definition })}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
            </>
          ) : null}
          {block.type === 'quiz_link' ? (
            <>
              <TextField
                label="Sınav ID"
                value={stringValue(block.payload, 'quizId')}
                onChangeText={(quizId) => update(index, { quizId })}
                autoCapitalize="none"
              />
              <TextField
                label="Başlık"
                value={stringValue(block.payload, 'title')}
                onChangeText={(title) => update(index, { title })}
              />
            </>
          ) : null}
          {block.type === 'knowledge_check' ? (
            <>
              <TextField
                label="Soru"
                value={stringValue(block.payload, 'question')}
                onChangeText={(question) => update(index, { question })}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
              <TextField
                label="Seçenekler (Metin | D/Y) — D doğru"
                value={optionsValue(block.payload.options)}
                onChangeText={(value) => update(index, { options: parseOptions(value) })}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
              />
              <TextField
                label="Açıklama"
                value={stringValue(block.payload, 'explanation')}
                onChangeText={(explanation) => update(index, { explanation })}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
            </>
          ) : null}
          {block.type === 'predict' ? (
            <>
              <TextField
                label="Dil"
                value={stringValue(block.payload, 'language')}
                onChangeText={(language) => update(index, { language })}
                autoCapitalize="none"
              />
              <TextField
                label="Kod"
                value={stringValue(block.payload, 'code')}
                onChangeText={(code) => update(index, { code })}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
              />
              <TextField
                label="Beklenen çıktı"
                value={stringValue(block.payload, 'expectedOutput')}
                onChangeText={(expectedOutput) => update(index, { expectedOutput })}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
              <TextField
                label="Açıklama"
                value={stringValue(block.payload, 'explanation')}
                onChangeText={(explanation) => update(index, { explanation })}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
            </>
          ) : null}
          {block.type === 'summary' ? (
            <TextField
              label="Özet maddeleri (her satır bir madde)"
              value={linesValue(block.payload.points)}
              onChangeText={(value) => update(index, { points: toLines(value) })}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
            />
          ) : null}
          {block.type === 'references' ? (
            <TextField
              label="Kaynaklar (Başlık | https://…)"
              value={recordsValue(block.payload.items, ['title', 'url'])}
              onChangeText={(value) =>
                update(index, {
                  items: parseRecords(value, (cells) => {
                    const [title = '', url = ''] = cells;
                    return title && url ? { title, url } : null;
                  }),
                })
              }
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
            />
          ) : null}
          {block.type === 'comparison' ? (
            <>
              <TextField
                label="Sol başlık"
                value={stringValue(block.payload, 'leftTitle')}
                onChangeText={(leftTitle) => update(index, { leftTitle })}
              />
              <TextField
                label="Sağ başlık"
                value={stringValue(block.payload, 'rightTitle')}
                onChangeText={(rightTitle) => update(index, { rightTitle })}
              />
              <TextField
                label="Satırlar (Etiket | Sol | Sağ)"
                value={recordsValue(block.payload.rows, ['label', 'left', 'right'])}
                onChangeText={(value) =>
                  update(index, {
                    rows: parseRecords(value, (cells) => {
                      const [label = '', left = '', right = ''] = cells;
                      return left && right ? { label, left, right } : null;
                    }),
                  })
                }
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
              />
            </>
          ) : null}
          {block.type === 'practice' ? (
            <>
              <TextField
                label="Hedef"
                value={stringValue(block.payload, 'objective')}
                onChangeText={(objective) => update(index, { objective })}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
              <TextField
                label="Gereksinimler (her satır bir madde)"
                value={linesValue(block.payload.requirements)}
                onChangeText={(value) => update(index, { requirements: toLines(value) })}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
              <TextField
                label="Çıktılar (her satır bir madde)"
                value={linesValue(block.payload.deliverables)}
                onChangeText={(value) => update(index, { deliverables: toLines(value) })}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
              />
            </>
          ) : null}
        </StudioSubCard>
      ))}

      <View style={styles.addBlockSection}>
        <Text variant="label" tone="secondary">
          Blok ekle
        </Text>
        <View style={styles.chipRow}>
          {BLOCK_TYPES.map((entry) => (
            <Chip key={entry.label} label={`+ ${entry.label}`} onPress={() => add(entry.type)} />
          ))}
        </View>
      </View>

      {message ? <StudioStatusBanner message={message} tone={messageTone} /> : null}
      <View style={styles.rowActions}>
        <Button
          label={busy ? 'Kaydediliyor…' : 'İçeriği Kaydet'}
          variant="primary"
          size="md"
          loading={busy}
          disabled={busy || !dirty}
          onPress={() => void save()}
          testID="lesson-blocks-save"
        />
        <Button
          label={preview ? 'Önizlemeyi Kapat' : 'Önizle'}
          variant="secondary"
          size="md"
          onPress={() => setPreview((value) => !value)}
          testID="lesson-blocks-preview"
        />
      </View>

      {preview ? (
        <StudioSubCard style={styles.stack} testID="lesson-blocks-preview-pane">
          <StudioSectionHeader title="Kullanıcı Görünümü" />
          {previewBlocks.length === 0 ? (
            <Text variant="caption" tone="secondary">
              Önizlenecek geçerli blok yok.
            </Text>
          ) : null}
          {previewBlocks.map((block, index) => (
            <LessonBlockRenderer
              key={`${block.id}-${index}`}
              block={block}
              trackVideoProgress={false}
              onOpenQuiz={() => undefined}
            />
          ))}
        </StudioSubCard>
      ) : null}

      <Dialog
        visible={confirmRemoveIndex !== null}
        title="Bloğu Sil"
        message={
          confirmRemoveIndex !== null
            ? `${confirmRemoveIndex + 1}. içerik bloğu taslaktan kaldırılacak. Devam edilsin mi?`
            : ''
        }
        confirmLabel="Sil"
        destructive
        onConfirm={() => {
          const targetIndex = confirmRemoveIndex;
          setConfirmRemoveIndex(null);
          if (targetIndex !== null) remove(targetIndex);
        }}
        onCancel={() => setConfirmRemoveIndex(null)}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACING.md },
  blockCard: { gap: SPACING.sm, padding: SPACING.md },
  addBlockSection: { gap: SPACING.xs },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, flexWrap: 'wrap' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  flex1: { flex: 1, minWidth: 0 },
});
