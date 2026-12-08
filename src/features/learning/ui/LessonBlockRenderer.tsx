import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type TextStyle,
} from 'react-native';
import type { LessonBlock, LessonId, QuizId } from '@/contracts/models';
import type { LearningRepository } from '@/contracts/repositories';
import { highlightCode, type CodeTokenKind } from '@/features/learning/domain/codeHighlight';
import { resolveYouTubeVideoId, sanitizeMediaUri } from '@/features/learning/domain/lessonContent';
import { LessonVideoPlayer } from '@/features/media/ui/LessonVideoPlayer';
import { isStorageMediaUri, resolveStorageMediaUri } from '@/features/media/services/courseMedia';
import { YouTubePlayer } from '@/features/media/ui/YouTubePlayer';
import { Badge, BottomSheet, Button, Card, Icon, Text } from '@/design-system/primitives';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { useTheme } from '@/providers/ThemeProvider';

export type ExtendedLessonBlock =
  | LessonBlock
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'resource';
      readonly title: string;
      readonly uri: string;
      readonly description?: string | null;
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'key_concept';
      readonly title?: string | null;
      readonly text: string;
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'warning';
      readonly title?: string | null;
      readonly text: string;
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'quote';
      readonly text: string;
      readonly author?: string | null;
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'quiz_link';
      readonly quizId: QuizId;
      readonly title?: string | null;
      readonly description?: string | null;
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'table';
      readonly headers: readonly string[];
      readonly rows: readonly (readonly string[])[];
      readonly caption: string | null;
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'expandable';
      readonly title: string;
      readonly text: string;
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'term';
      readonly term: string;
      readonly definition: string;
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'knowledge_check';
      readonly question: string;
      readonly options: readonly { readonly label: string; readonly correct: boolean }[];
      readonly explanation: string | null;
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'predict';
      readonly code: string;
      readonly language: string;
      readonly expectedOutput: string;
      readonly explanation: string | null;
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'summary';
      readonly points: readonly string[];
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'references';
      readonly items: readonly { readonly title: string; readonly url: string }[];
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'comparison';
      readonly leftTitle: string;
      readonly rightTitle: string;
      readonly rows: readonly { readonly label: string; readonly left: string; readonly right: string }[];
    }
  | {
      readonly id: string;
      readonly lessonId: LessonId;
      readonly position: number;
      readonly type: 'youtube';
      readonly videoId: string;
      readonly title?: string | null;
    };

/**
 * The lesson header already shows the lesson title; a leading heading block with
 * the same text repeats it verbatim.
 */
const cellTextStyle =
  Platform.OS === 'web' ? ({ wordBreak: 'break-word' } as unknown as TextStyle) : undefined;

export function omitLeadingHeadingRepeatingTitle(
  blocks: readonly ExtendedLessonBlock[],
  title: string,
): ExtendedLessonBlock[] {
  const normalize = (value: string) => value.trim().toLocaleLowerCase('tr-TR');
  const sorted = [...blocks].sort((a, b) => a.position - b.position);
  const first = sorted[0];
  if (first?.type === 'heading' && normalize(first.text) === normalize(title)) {
    return sorted.slice(1);
  }
  return sorted;
}

export interface LessonBlockRendererProps {
  block: ExtendedLessonBlock;
  learningRepo?: LearningRepository;
  initialVideoPositionSeconds?: number;
  initialVideoRevision?: number;
  initialVideoPlaybackRate?: number;
  onCopyCode?: (code: string) => void | Promise<void>;
  onOpenQuiz?: (quizId: QuizId) => void;
  onMinimizeVideo?: (state: { title: string; positionSeconds: number; isPlaying: boolean }) => void;
}

function ResolvedStorageMedia({
  uri,
  children,
}: {
  uri: string;
  children: (resolvedUri: string) => React.ReactNode;
}) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; url?: string }>({ status: 'loading' });
  useEffect(() => {
    let active = true;
    void resolveStorageMediaUri(uri).then((result) => {
      if (!active) return;
      setState(result.ok ? { status: 'ready', url: result.data } : { status: 'error' });
    });
    return () => {
      active = false;
    };
  }, [uri]);
  if (state.status === 'loading') {
    return (
      <Card>
        <View style={styles.rowGap}>
          <ActivityIndicator />
          <Text variant="caption" tone="secondary">Video hazırlanıyor…</Text>
        </View>
      </Card>
    );
  }
  if (state.status === 'error' || !state.url) {
    return (
      <Card>
        <View style={styles.rowGap}>
          <Icon name="videocam-off-outline" size={22} tone="warning" />
          <Text variant="label">Video yüklenemedi veya erişim yetkiniz yok.</Text>
        </View>
      </Card>
    );
  }
  return <>{children(state.url)}</>;
}

function SafeImageBlock({
  block,
}: {
  block: Extract<LessonBlock, { type: 'image' }>;
}) {
  const { colors } = useTheme();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const safeSrc = sanitizeMediaUri(block.src);

  if (!safeSrc) {
    return (
      <Card testID={`unsafe-media-fallback-${block.id}`}>
        <View style={styles.rowGap}>
          <Icon name="shield-outline" size={22} tone="warning" />
          <Text variant="label">Görsel bağlantısı güvenlik nedeniyle engellendi</Text>
        </View>
      </Card>
    );
  }

  return (
    <Card testID={`lesson-block-image-${block.id}`} padded={false} style={styles.overflowHidden}>
      <View style={[styles.imageWrap, { backgroundColor: colors.surfaceMuted }]}>
        {failed ? (
          <View style={styles.imageFallback}>
            <Icon name="image-outline" size={28} tone="muted" />
            <Text variant="caption" tone="secondary" align="center">
              {block.alt || 'Görsel yüklenemedi'}
            </Text>
          </View>
        ) : (
          <>
            <Image
              source={{ uri: safeSrc }}
              accessibilityLabel={block.alt || 'Ders görseli'}
              resizeMode="contain"
              style={styles.image}
              onLoadEnd={() => setLoading(false)}
              onError={() => {
                setLoading(false);
                setFailed(true);
              }}
            />
            {loading ? (
              <View style={styles.imageLoader}>
                <ActivityIndicator size="small" color={colors.accent.primary} />
              </View>
            ) : null}
          </>
        )}
      </View>
      {block.caption ? (
        <View style={styles.captionWrap}>
          <Text variant="caption" tone="secondary">
            {block.caption}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

/**
 * Denser tables scroll inside their own container instead of squeezing every
 * column into the card. Each column gets a readable, content-driven width that
 * is shared by the header and every body row so the grid stays aligned.
 */
export const TABLE_COLUMN_MIN_WIDTH = 132;
export const TABLE_COLUMN_MAX_WIDTH = 240;
const TABLE_CHAR_WIDTH = 7;
// 2 x paddingHorizontal (10) + breathing room so Turkish glyphs do not touch the border.
const TABLE_CELL_HORIZONTAL_PADDING = 24;

export function computeTableColumnWidths(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): number[] {
  return headers.map((header, column) => {
    let longest = header.length;
    for (const row of rows) {
      const cell = row[column];
      if (typeof cell === 'string' && cell.length > longest) longest = cell.length;
    }
    const contentWidth = longest * TABLE_CHAR_WIDTH + TABLE_CELL_HORIZONTAL_PADDING;
    return Math.min(
      TABLE_COLUMN_MAX_WIDTH,
      Math.max(TABLE_COLUMN_MIN_WIDTH, Math.ceil(contentWidth)),
    );
  });
}

function TableBlock({ block }: { block: Extract<ExtendedLessonBlock, { type: 'table' }> }) {
  const { colors } = useTheme();
  // Up to three columns share the card width and wrap; denser tables keep a
  // readable minimum column width and scroll horizontally inside the card.
  const scrollable = block.headers.length >= 4;
  const columnWidths = React.useMemo(
    () => (scrollable ? computeTableColumnWidths(block.headers, block.rows) : null),
    [scrollable, block.headers, block.rows],
  );
  const tableWidth = columnWidths ? columnWidths.reduce((sum, width) => sum + width, 0) : undefined;
  const cellStyle = (column: number) =>
    scrollable
      ? [styles.tableCell, { width: columnWidths?.[column] ?? TABLE_COLUMN_MIN_WIDTH }]
      : [styles.tableCell, styles.tableCellFlex];

  const table = (
    <View
      testID={`lesson-block-table-grid-${block.id}`}
      style={[
        styles.table,
        scrollable ? { width: tableWidth } : styles.tableFluid,
        { borderColor: colors.border.subtle },
      ]}
      accessibilityLabel={block.caption ?? 'Ders tablosu'}
    >
      <View style={[styles.tableRow, { borderBottomColor: colors.border.subtle, backgroundColor: colors.surfaceMuted }]}>
        {block.headers.map((header, index) => (
          <View
            key={`h-${index}`}
            style={cellStyle(index)}
            testID={`lesson-block-table-cell-${block.id}-h-${index}`}
          >
            <Text variant="label" style={cellTextStyle}>{header}</Text>
          </View>
        ))}
      </View>
      {block.rows.map((row, rowIndex) => (
        <View key={`r-${rowIndex}`} style={[styles.tableRow, { borderBottomColor: colors.border.subtle }]}>
          {row.map((cell, cellIndex) => (
            <View
              key={`c-${rowIndex}-${cellIndex}`}
              style={cellStyle(cellIndex)}
              testID={`lesson-block-table-cell-${block.id}-r-${rowIndex}-${cellIndex}`}
            >
              <Text variant="caption" style={cellTextStyle}>{cell}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );

  return (
    <Card testID={`lesson-block-table-${block.id}`}>
      {block.caption ? <Text variant="cardTitle">{block.caption}</Text> : null}
      {scrollable ? (
        <ScrollView
          testID={`lesson-block-table-scroll-${block.id}`}
          horizontal
          showsHorizontalScrollIndicator
          accessibilityLabel={block.caption ?? 'Ders tablosu'}
        >
          {table}
        </ScrollView>
      ) : (
        table
      )}
    </Card>
  );
}

function ExpandableBlock({ block }: { block: Extract<ExtendedLessonBlock, { type: 'expandable' }> }) {
  const [open, setOpen] = useState(false);
  return (
    <Card testID={`lesson-block-expandable-${block.id}`}>
      <Pressable
        onPress={() => setOpen((value) => !value)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={block.title}
        style={[styles.rowBetween, { minHeight: 44 }]}
      >
        <Text variant="cardTitle" style={styles.flex1}>{block.title}</Text>
        <Icon name={open ? 'chevron-up-outline' : 'chevron-down-outline'} size={18} tone="muted" />
      </Pressable>
      {open ? <Text variant="body" style={styles.expandedText}>{block.text}</Text> : null}
    </Card>
  );
}

function TermBlock({ block }: { block: Extract<ExtendedLessonBlock, { type: 'term' }> }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityHint="Teknik terim açıklamasını açar"
        accessibilityLabel={block.term}
        style={({ pressed }) => [
          styles.termChip,
          {
            backgroundColor: colors.surfaceMuted,
            borderColor: colors.border.subtle,
            opacity: pressed ? 0.8 : 1,
          },
        ]}
        testID={`lesson-block-term-${block.id}`}
      >
        <Icon name="book-outline" size={15} tone="accent" />
        <Text variant="label" tone="accent">{block.term}</Text>
        <Icon name="information-circle-outline" size={15} tone="accent" />
      </Pressable>
      <BottomSheet visible={open} title={block.term} onClose={() => setOpen(false)}>
        <Text variant="body">{block.definition}</Text>
      </BottomSheet>
    </>
  );
}

function KnowledgeCheckBlock({ block }: { block: Extract<ExtendedLessonBlock, { type: 'knowledge_check' }> }) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState<number | null>(null);
  return (
    <Card testID={`lesson-block-knowledge-check-${block.id}`} style={styles.knowledgeCard}>
      <Badge label="Bilgi kontrolü" tone="accent" icon="help-circle-outline" />
      <Text variant="cardTitle">{block.question}</Text>
      {block.options.map((option, index) => {
        const chosen = selected === index;
        const reveal = selected !== null;
        const borderColor = reveal
          ? option.correct ? colors.success : chosen ? colors.danger : colors.border.subtle
          : colors.border.subtle;
        return (
          <Pressable
            key={`${block.id}-opt-${index}`}
            onPress={() => setSelected(index)}
            accessibilityRole="radio"
            accessibilityState={{ selected: chosen }}
            aria-checked={chosen}
            accessibilityLabel={option.label}
            style={[styles.knowledgeOption, { borderColor, backgroundColor: chosen ? colors.surfaceMuted : colors.surface }]}
          >
            <Icon
              name={reveal ? (option.correct ? 'checkmark-circle' : chosen ? 'close-circle' : 'ellipse-outline') : chosen ? 'radio-button-on' : 'radio-button-off'}
              size={18}
              tone={reveal ? (option.correct ? 'success' : chosen ? 'danger' : 'muted') : 'accent'}
            />
            <Text variant="body" style={styles.flex1}>{option.label}</Text>
          </Pressable>
        );
      })}
      {selected !== null && block.explanation ? (
        <Text variant="caption" tone="secondary" testID={`knowledge-check-explanation-${block.id}`}>{block.explanation}</Text>
      ) : null}
      <Text variant="caption" tone="muted">Bu kontrol notlanmaz; resmî değerlendirme değildir.</Text>
    </Card>
  );
}

function PredictBlock({ block }: { block: Extract<ExtendedLessonBlock, { type: 'predict' }> }) {
  const { colors } = useTheme();
  const [revealed, setRevealed] = useState(false);
  return (
    <Card testID={`lesson-block-predict-${block.id}`} style={styles.knowledgeCard}>
      <Badge label="Kod çıktısını tahmin et" tone="neutral" icon="terminal-outline" />
      <View style={[styles.codeBlock, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
        <Text variant="caption" tone="muted">{block.language}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} tabIndex={0}>
          <Text style={[styles.codeText, { color: colors.text.primary }]}>{block.code}</Text>
        </ScrollView>
      </View>
      <Button
        label={revealed ? 'Çıktıyı gizle' : 'Çıktıyı göster'}
        variant="secondary"
        size="md"
        onPress={() => setRevealed((value) => !value)}
      />
      {revealed ? (
        <View style={[styles.predictOutput, { backgroundColor: colors.successSubtle, borderColor: colors.success }]}>
          <Text variant="caption" tone="success">Beklenen çıktı</Text>
          <Text variant="body">{block.expectedOutput}</Text>
          {block.explanation ? <Text variant="caption" tone="secondary">{block.explanation}</Text> : null}
        </View>
      ) : null}
    </Card>
  );
}

function SummaryBlock({ block }: { block: Extract<ExtendedLessonBlock, { type: 'summary' }> }) {
  return (
    <Card testID={`lesson-block-summary-${block.id}`} style={styles.knowledgeCard}>
      <Text variant="cardTitle">Ders özeti</Text>
      {block.points.map((point, index) => (
        <View key={`${block.id}-p-${index}`} style={styles.hintRow}>
          <Icon name="sparkles-outline" size={16} tone="accent" />
          <Text variant="body" tone="secondary" style={styles.flex1}>{point}</Text>
        </View>
      ))}
    </Card>
  );
}

function ReferencesBlock({ block }: { block: Extract<ExtendedLessonBlock, { type: 'references' }> }) {
  const [error, setError] = useState(false);
  return (
    <Card testID={`lesson-block-references-${block.id}`} style={styles.knowledgeCard}>
      <Text variant="cardTitle">Güvenilir kaynaklar</Text>
      {block.items.map((item, index) => (
        <Pressable
          key={`${block.id}-ref-${index}`}
          onPress={() => {
            setError(false);
            void Linking.openURL(item.url).catch(() => setError(true));
          }}
          accessibilityRole="link"
          accessibilityLabel={item.title}
          style={styles.referenceRow}
        >
          <Icon name="open-outline" size={16} tone="accent" />
          <Text variant="body" tone="accent" style={styles.flex1}>{item.title}</Text>
        </Pressable>
      ))}
      {error ? <Text variant="caption" tone="danger">Kaynak açılamadı.</Text> : null}
    </Card>
  );
}

function ComparisonBlock({ block }: { block: Extract<ExtendedLessonBlock, { type: 'comparison' }> }) {
  const { colors } = useTheme();
  return (
    <Card testID={`lesson-block-comparison-${block.id}`} style={styles.knowledgeCard}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} tabIndex={0}>
        <View style={[styles.comparison, { borderColor: colors.border.subtle }]}>
          <View style={[styles.comparisonRow, { backgroundColor: colors.surfaceMuted, borderBottomColor: colors.border.subtle }]}>
            <View style={styles.comparisonLabel}><Text variant="label"> </Text></View>
            <View style={styles.comparisonCell}><Text variant="label">{block.leftTitle}</Text></View>
            <View style={styles.comparisonCell}><Text variant="label">{block.rightTitle}</Text></View>
          </View>
          {block.rows.map((row, index) => (
            <View key={`${block.id}-c-${index}`} style={[styles.comparisonRow, { borderBottomColor: colors.border.subtle }]}>
              <View style={styles.comparisonLabel}><Text variant="caption" tone="muted">{row.label}</Text></View>
              <View style={styles.comparisonCell}><Text variant="caption">{row.left}</Text></View>
              <View style={styles.comparisonCell}><Text variant="caption">{row.right}</Text></View>
            </View>
          ))}
        </View>
      </ScrollView>
    </Card>
  );
}

function CodeBlock({
  block,
  onCopyCode,
}: {
  block: Extract<LessonBlock, { type: 'code' }>;
  onCopyCode?: (code: string) => void | Promise<void>;
}) {
  const { colors } = useTheme();
  const [copied, setCopied] = useState(false);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokens = React.useMemo(
    () => highlightCode(block.code, block.language),
    [block.code, block.language],
  );
  const tokenColor = (kind: CodeTokenKind): string => {
    switch (kind) {
      case 'keyword':
      case 'tag':
        return colors.accent.primary;
      case 'string':
        return colors.success;
      case 'number':
        return colors.info;
      case 'comment':
        return colors.text.muted;
      case 'function':
        return colors.warning;
      case 'attr':
        return colors.info;
      case 'operator':
        return colors.text.secondary;
      default:
        return colors.text.primary;
    }
  };

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const [copyError, setCopyError] = useState(false);
  const handleCopy = async () => {
    setCopyError(false);
    try {
      const nav = (globalThis as { navigator?: { clipboard?: { writeText?: (t: string) => Promise<void> } } })
        .navigator;
      if (onCopyCode) await onCopyCode(block.code);
      else if (nav?.clipboard?.writeText) await nav.clipboard.writeText(block.code);
      else throw new Error('Clipboard unavailable');
      setCopied(true);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  };

  return (
    <Card testID={`lesson-block-code-${block.id}`} padded={false} style={styles.overflowHidden}>
      <View
        style={[
          styles.codeHeader,
          { backgroundColor: colors.surfaceMuted, borderBottomColor: colors.border.subtle },
        ]}
      >
        <View style={styles.rowGap}>
          <Icon name="code-slash-outline" size={16} tone="accent" />
          <Text variant="label">{block.filename ?? block.language}</Text>
        </View>
        <Pressable
          testID={`code-copy-${block.id}`}
          onPress={() => void handleCopy()}
          accessibilityRole="button"
          accessibilityLabel={copied ? 'Kod kopyalandı' : 'Kodu kopyala'}
          style={[styles.copyBtn, { minHeight: getMinTouchTarget() }]}
        >
          <Icon name={copied ? 'checkmark-outline' : 'copy-outline'} size={16} tone="accent" />
          <Text variant="caption" tone="accent">
            {copied ? 'Kopyalandı' : 'Kopyala'}
          </Text>
        </Pressable>
      </View>
      {copyError ? <Text tone="danger">Kod kopyalanamadı.</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator tabIndex={0} contentContainerStyle={styles.codeScroll}>
        <Text variant="body" style={styles.codeText} selectable>
          {tokens.map((token, index) => (
            <Text
              key={`${block.id}-tok-${index}`}
              variant="body"
              style={[styles.codeText, { color: tokenColor(token.kind) }]}
            >
              {token.text}
            </Text>
          ))}
        </Text>
      </ScrollView>
    </Card>
  );
}

function FlashcardsBlock({
  block,
}: {
  block: Extract<LessonBlock, { type: 'flashcards' }>;
}) {
  const { colors } = useTheme();
  const [flippedMap, setFlippedMap] = useState<Record<string, boolean>>({});

  return (
    <View testID={`lesson-block-flashcards-${block.id}`} style={styles.stackGap}>
      {block.cards.map((card, index) => {
        const key = card.id ?? `${block.id}-card-${index}`;
        const isFlipped = Boolean(flippedMap[key]);
        return (
          <Card
            key={key}
            onPress={() => setFlippedMap((prev) => ({ ...prev, [key]: !prev[key] }))}
            accessibilityLabel={isFlipped ? `Arka yüz: ${card.back}` : `Ön yüz: ${card.front}`}
            style={{ backgroundColor: isFlipped ? colors.accent.subtle : colors.surface }}
          >
            <View style={styles.flashcardHeader}>
              <Badge label={isFlipped ? 'Cevap' : 'Soru'} tone={isFlipped ? 'accent' : 'neutral'} />
              <Text variant="caption" tone="muted">
                Çevirmek için dokunun
              </Text>
            </View>
            <Text variant="cardTitle">{isFlipped ? card.back : card.front}</Text>
          </Card>
        );
      })}
    </View>
  );
}

/**
 * Renders every `LessonBlock` union member (plus extended resource/key_concept/warning/quote/quiz_link)
 * with URI sanitization and a safe fallback card for unknown block types.
 */
export function LessonBlockRenderer({
  block,
  learningRepo,
  initialVideoPositionSeconds = 0,
  initialVideoRevision = 0,
  initialVideoPlaybackRate = 1,
  onCopyCode,
  onOpenQuiz,
  onMinimizeVideo,
}: LessonBlockRendererProps) {
  const { colors } = useTheme();
  const [resourceError, setResourceError] = useState(false);

  switch (block.type) {
    case 'heading': {
      const variant = block.level <= 2 ? 'sectionTitle' : 'cardTitle';
      return (
        <Text
          testID={`lesson-block-heading-${block.id}`}
          variant={variant}
          accessibilityRole="header"
        >
          {block.text}
        </Text>
      );
    }

    case 'paragraph':
    case 'markdown':
      return (
        <Text testID={`lesson-block-text-${block.id}`} variant="body">
          {block.text}
        </Text>
      );

    case 'callout':
    case 'key_concept':
      return (
        <Card
          testID={`lesson-block-${block.type}-${block.id}`}
          style={{ backgroundColor: colors.accent.subtle, borderColor: colors.accent.primary }}
        >
          <View style={styles.rowGap}>
            <Icon name="bulb-outline" size={18} tone="accent" />
            <Text variant="label" tone="accent">
              {block.title ?? (block.type === 'key_concept' ? 'Anahtar Kavram' : 'Not')}
            </Text>
          </View>
          <Text variant="body">{block.text}</Text>
        </Card>
      );

    case 'warning':
      return (
        <Card
          testID={`lesson-block-warning-${block.id}`}
          style={{ backgroundColor: colors.warningSubtle, borderColor: colors.warning }}
        >
          <View style={styles.rowGap}>
            <Icon name="warning-outline" size={18} tone="warning" />
            <Text variant="label" tone="warning">
              {block.title ?? 'Dikkat'}
            </Text>
          </View>
          <Text variant="body">{block.text}</Text>
        </Card>
      );

    case 'quote':
      return (
        <View
          testID={`lesson-block-quote-${block.id}`}
          style={[
            styles.quoteBox,
            {
              backgroundColor: colors.surfaceMuted,
              borderLeftColor: colors.accent.primary,
            },
          ]}
        >
          <Text variant="body">{block.text}</Text>
          {block.author ? (
            <Text variant="caption" tone="secondary">
              — {block.author}
            </Text>
          ) : null}
        </View>
      );

    case 'bullets':
      return (
        <View testID={`lesson-block-bullets-${block.id}`} style={styles.stackGap}>
          {block.points.map((point, index) => (
            <View key={`${block.id}-pt-${index}`} style={styles.bulletRow}>
              <Text variant="body" tone="accent">
                •
              </Text>
              <Text variant="body" style={styles.flex1}>
                {point}
              </Text>
            </View>
          ))}
        </View>
      );

    case 'steps':
      return (
        <View testID={`lesson-block-steps-${block.id}`} style={styles.stackGap}>
          {block.steps.map((step, index) => (
            <Card key={`${block.id}-step-${index}`}>
              <View style={styles.stepRow}>
                <View style={[styles.stepNum, { backgroundColor: colors.accent.primary }]}>
                  <Text variant="label" tone="onPrimary" tabular>
                    {index + 1}
                  </Text>
                </View>
                <View style={styles.flex1}>
                  <Text variant="cardTitle">{step.title}</Text>
                  {step.description ? (
                    <Text variant="body" tone="secondary">
                      {step.description}
                    </Text>
                  ) : null}
                </View>
              </View>
            </Card>
          ))}
        </View>
      );

    case 'flashcards':
      return <FlashcardsBlock block={block} />;

    case 'code':
      return <CodeBlock block={block} onCopyCode={onCopyCode} />;

    case 'image':
      return <SafeImageBlock block={block} />;

    case 'video': {
      const renderNativeVideo = (resolvedUri: string) => (
        <LessonVideoPlayer
          lessonId={block.lessonId}
          uri={resolvedUri}
          learningRepo={learningRepo}
          initialPositionSeconds={initialVideoPositionSeconds}
          initialRevision={initialVideoRevision}
          initialPlaybackRate={initialVideoPlaybackRate}
          caption={block.caption}
          onMinimize={
            onMinimizeVideo
              ? (state) =>
                  onMinimizeVideo({
                    title: block.caption ?? 'Ders Videosu',
                    positionSeconds: state.positionSeconds,
                    isPlaying: state.isPlaying,
                  })
              : undefined
          }
          testID={`lesson-block-video-${block.id}`}
        />
      );
      if (block.uri && isStorageMediaUri(block.uri)) {
        return (
          <ResolvedStorageMedia key={block.uri} uri={block.uri}>
            {(resolvedUri) => renderNativeVideo(resolvedUri)}
          </ResolvedStorageMedia>
        );
      }
      const youtubeVideoId =
        resolveYouTubeVideoId(block.videoId) ?? (block.uri ? resolveYouTubeVideoId(block.uri) : null);
      if (youtubeVideoId) {
        return (
          <YouTubePlayer
            videoId={youtubeVideoId}
            title={block.caption ?? 'Ders videosu'}
            testID={`lesson-block-video-${block.id}`}
          />
        );
      }
      const safeUri = sanitizeMediaUri(block.uri);
      if (!safeUri) {
        return (
          <Card testID={`unsafe-media-fallback-${block.id}`}>
            <View style={styles.rowGap}>
              <Icon name="videocam-off-outline" size={22} tone="warning" />
              <Text variant="label">Video kaynağı güvenli değil veya mevcut değil</Text>
            </View>
          </Card>
        );
      }
      return renderNativeVideo(safeUri);
    }

    case 'youtube':
      return (
        <View testID={`lesson-block-youtube-${block.id}`} style={styles.stackGap}>
          <Text variant="label" tone="secondary">
            {block.title ?? 'Video ders'}
          </Text>
          <YouTubePlayer
            videoId={block.videoId}
            title={block.title ?? 'Ders videosu'}
            testID={`lesson-youtube-player-${block.id}`}
          />
        </View>
      );

    case 'practice':
      return (
        <Card testID={`lesson-block-practice-${block.id}`}>
          <Badge label="Uygulama Görevi" tone="info" icon="construct-outline" />
          <Text variant="cardTitle">{block.objective}</Text>
          {block.requirements.length > 0 ? (
            <View style={styles.stackGap}>
              <Text variant="label" tone="secondary">
                Gereksinimler
              </Text>
              {block.requirements.map((req, i) => (
                <Text key={`${block.id}-req-${i}`} variant="body">
                  • {req}
                </Text>
              ))}
            </View>
          ) : null}
          {block.deliverables.length > 0 ? (
            <View style={styles.stackGap}>
              <Text variant="label" tone="secondary">
                Çıktılar
              </Text>
              {block.deliverables.map((deliv, i) => (
                <Text key={`${block.id}-deliv-${i}`} variant="body">
                  ✓ {deliv}
                </Text>
              ))}
            </View>
          ) : null}
        </Card>
      );

    case 'resource': {
      const safeResourceUri = sanitizeMediaUri(block.uri);
      if (!safeResourceUri) {
        return (
          <Card testID={`unsafe-resource-fallback-${block.id}`}>
            <View style={styles.rowGap}>
              <Icon name="shield-outline" size={20} tone="warning" />
              <Text variant="label">Güvensiz kaynak bağlantısı engellendi</Text>
            </View>
          </Card>
        );
      }
      return (
        <Card testID={`lesson-block-resource-${block.id}`}>
          <View style={styles.rowBetween}>
            <View style={styles.flex1}>
              <Text variant="cardTitle">{block.title}</Text>
              {block.description ? (
                <Text variant="caption" tone="secondary">
                  {block.description}
                </Text>
              ) : null}
            </View>
            {/^https?:\/\//i.test(safeResourceUri) ? <Button
              testID={`resource-open-${block.id}`}
              label="Kaynağı Aç"
              variant="secondary"
              size="md"
              leadingIcon="open-outline"
              onPress={() => { setResourceError(false); void Linking.openURL(safeResourceUri).catch(() => setResourceError(true)); }}
            /> : <Text tone="secondary">Kaynak bağlantısı kullanılamıyor.</Text>}
          </View>
          {resourceError ? <Text tone="danger">Kaynak açılamadı.</Text> : null}
        </Card>
      );
    }

    case 'quiz_link':
      return (
        <Card
          testID={`lesson-block-quiz-link-${block.id}`}
          style={{ borderColor: colors.accent.primary }}
        >
          <View style={styles.rowBetween}>
            <View style={styles.flex1}>
              <Text variant="cardTitle">{block.title ?? 'Değerlendirme Sınavı'}</Text>
              {block.description ? (
                <Text variant="caption" tone="secondary">
                  {block.description}
                </Text>
              ) : null}
            </View>
            <Button
              testID={`quiz-link-open-${block.id}`}
              label="Sınava Geç"
              size="md"
              onPress={() => onOpenQuiz?.(block.quizId)}
            />
          </View>
        </Card>
      );

    case 'table':
      return <TableBlock block={block} />;

    case 'knowledge_check':
      return <KnowledgeCheckBlock block={block} />;

    case 'predict':
      return <PredictBlock block={block} />;

    case 'summary':
      return <SummaryBlock block={block} />;

    case 'references':
      return <ReferencesBlock block={block} />;

    case 'comparison':
      return <ComparisonBlock block={block} />;

    case 'expandable':
      return <ExpandableBlock block={block} />;

    case 'term':
      return <TermBlock block={block} />;

    case 'unknown':
    default:
      return (
        <Card testID={`lesson-block-unknown-${block.id}`}>
          <View style={styles.rowGap}>
            <Icon name="cube-outline" size={20} tone="muted" />
            <View style={styles.flex1}>
              <Text variant="label">Desteklenmeyen içerik bloğu</Text>
              <Text variant="caption" tone="secondary">
                Blok türü: {block.type === 'unknown' ? block.rawType : 'bilinmeyen'}
              </Text>
            </View>
          </View>
        </Card>
      );
  }
}

const styles = StyleSheet.create({
  overflowHidden: {
    overflow: 'hidden',
  },
  rowGap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
  },
  stackGap: {
    gap: SPACING.sm,
  },
  expandedText: { marginTop: SPACING.sm },
  termChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    alignSelf: 'flex-start',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    minHeight: getMinTouchTarget(),
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.pill,
  },
  table: { borderWidth: BORDER_WIDTH.thin, borderRadius: RADIUS.md, overflow: 'hidden' },
  tableFluid: { width: '100%' },
  tableRow: { flexDirection: 'row', borderBottomWidth: BORDER_WIDTH.hairline },
  tableCell: { paddingHorizontal: SPACING.sm + 2, paddingVertical: SPACING.sm },
  tableCellFlex: { flex: 1, minWidth: 0 },
  knowledgeCard: { gap: SPACING.md },
  hintRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  knowledgeOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    minHeight: getMinTouchTarget(),
  },
  predictOutput: {
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  referenceRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, minHeight: getMinTouchTarget() },
  comparison: { borderWidth: BORDER_WIDTH.thin, borderRadius: RADIUS.md, overflow: 'hidden' },
  comparisonRow: { flexDirection: 'row', borderBottomWidth: BORDER_WIDTH.hairline },
  comparisonLabel: { width: 112, paddingHorizontal: SPACING.sm, paddingVertical: SPACING.sm },
  comparisonCell: { width: 172, paddingHorizontal: SPACING.sm, paddingVertical: SPACING.sm },
  codeBlock: {
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  flex1: {
    flex: 1,
    minWidth: 0,
  },
  imageWrap: {
    width: '100%',
    aspectRatio: 16 / 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  imageLoader: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
    gap: SPACING.xs,
  },
  captionWrap: {
    padding: SPACING.md,
  },
  codeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderBottomWidth: 1,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
  },
  codeScroll: {
    padding: SPACING.md,
  },
  codeText: {
    fontFamily: 'monospace',
  },
  flashcardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  quoteBox: {
    borderLeftWidth: 4,
    padding: SPACING.md,
    borderRadius: RADIUS.sm,
    gap: SPACING.xs,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
  },
  stepNum: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
