import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SupabaseStudioRepository } from '@/features/studio/data/supabaseStudioRepository';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { useReviewCourse, useReviewQueue } from '@/features/studio/hooks/useStudio';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Header,
  Screen,
  Skeleton,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useAuthGate } from '@/providers/AuthGateContext';

export interface ContentReviewScreenProps {
  readonly repo?: StudioAdminRepository;
}

function formatDate(value: string | null): string {
  if (!value) return 'Tarih yok';
  return new Date(value).toLocaleDateString('tr-TR');
}

export function ContentReviewScreen({ repo }: ContentReviewScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = session?.user.id ?? null;
  const resolvedRepo = useMemo(() => repo ?? new SupabaseStudioRepository(), [repo]);
  const queue = useReviewQueue(resolvedRepo, accountId);
  const review = useReviewCourse(resolvedRepo, accountId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const submit = (courseId: string, decision: 'approve' | 'request_changes' | 'publish') => {
    review.mutate(
      { courseId, decision, note: note.trim() || null },
      {
        onSuccess: () => {
          setSelectedId(null);
          setNote('');
        },
      },
    );
  };

  return (
    <Screen scroll testID="content-review-screen">
      <Header
        title="İçerik İncelemesi"
        subtitle="Eğitmenlerin incelemeye gönderdiği eğitimler"
        showBack
        onBack={() => router.back()}
      />

      <Card style={styles.card}>
        {queue.isLoading ? (
          <>
            <Skeleton height={72} />
            <Skeleton height={72} />
          </>
        ) : queue.error ? (
          <ErrorState message={queue.error.safeMessage} onRetry={() => void queue.refetch()} />
        ) : (queue.data ?? []).length === 0 ? (
          <EmptyState
            title="İnceleme bekleyen eğitim yok"
            description="Eğitmenler incelenmeye gönderdiğinde eğitimler burada listelenir."
            icon="checkmark-done-outline"
          />
        ) : (
          (queue.data ?? []).map((item) => (
            <View key={item.id} style={styles.item} testID={`review-item-${item.id}`}>
              <View style={styles.headingRow}>
                <View style={styles.flex1}>
                  <Text variant="cardTitle">{item.title}</Text>
                  <Text variant="caption" tone="secondary">/{item.slug} · Gönderim: {formatDate(item.submittedAt)}</Text>
                </View>
                <Badge label="İncelemede" tone="warning" />
              </View>
              {item.reviewNote ? (
                <Text variant="caption" tone="muted">Not: {item.reviewNote}</Text>
              ) : null}
              {selectedId === item.id ? (
                <View style={styles.form}>
                  <TextField
                    label="İnceleme notu (isteğe bağlı)"
                    accessibilityLabel="İnceleme notu"
                    value={note}
                    onChangeText={setNote}
                    multiline
                  />
                  <View style={styles.actions}>
                    <Button
                      label="Onayla"
                      variant="secondary"
                      size="sm"
                      disabled={review.isPending}
                      onPress={() => submit(item.id, 'approve')}
                    />
                    <Button
                      label="Düzeltme iste"
                      variant="ghost"
                      size="sm"
                      disabled={review.isPending}
                      onPress={() => submit(item.id, 'request_changes')}
                    />
                    <Button
                      label="Yayınla"
                      variant="primary"
                      size="sm"
                      loading={review.isPending}
                      disabled={review.isPending}
                      onPress={() => submit(item.id, 'publish')}
                      testID={`review-publish-${item.id}`}
                    />
                  </View>
                  <Button label="Vazgeç" variant="ghost" size="sm" onPress={() => setSelectedId(null)} />
                  {review.isError ? <Text variant="caption" tone="danger">{review.error.safeMessage}</Text> : null}
                </View>
              ) : (
                <Button
                  label="İncele"
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={() => {
                    setSelectedId(item.id);
                    setNote('');
                  }}
                  testID={`review-open-${item.id}`}
                />
              )}
            </View>
          ))
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: SPACING.lg },
  item: { gap: SPACING.sm },
  headingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  flex1: { flex: 1, gap: SPACING.xs },
  form: { gap: SPACING.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
