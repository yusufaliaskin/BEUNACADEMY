import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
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
import { getLanguage, localeTag } from '@/localization/languageStore';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

export interface ContentReviewScreenProps {
  readonly repo?: StudioAdminRepository;
}

function formatDate(value: string | null): string {
  if (!value) return 'Tarih yok';
  return new Date(value).toLocaleDateString(localeTag(getLanguage()));
}

export function ContentReviewScreen({ repo }: ContentReviewScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = session?.user.id ?? null;
  const resolvedRepo = useMemo(() => repo ?? new SupabaseStudioRepository(), [repo]);
  const queue = useReviewQueue(resolvedRepo, accountId);
  const review = useReviewCourse(resolvedRepo, accountId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedRevision, setSelectedRevision] = useState<number | undefined>();
  const [note, setNote] = useState('');
  const showReviewSkeleton = useDelayedLoading(queue.isLoading);

  const submit = (courseId: string, decision: 'approve' | 'request_changes' | 'publish') => {
    if (review.isPending || (selectedRevision !== undefined && decision === 'request_changes' && !note.trim())) return;
    review.mutate(
      { courseId, decision, note: note.trim() || null, expectedRevision: selectedRevision },
      {
        onSuccess: () => {
          setSelectedId(null);
          setNote('');
        },
        onError: (error) => {
          if (error.code === 'CONFLICT') {
            setSelectedId(null);
            void queue.refetch();
          }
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
        onBack={() => safeBack(router, '/studio')}
      />

      <Button label="Revizyon İncelemeleri" variant="secondary"
        onPress={() => router.push('/studio/revision-reviews' as never)} />
      <Card style={styles.card}>
        {review.isError ? <ErrorState message={review.error.safeMessage} /> : null}
        {showReviewSkeleton ? (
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
                  <Text variant="cardTitle" numberOfLines={2}>{item.title}</Text>
                  <Text variant="caption" tone="secondary" numberOfLines={1}>/{item.slug} · Gönderim: {formatDate(item.submittedAt)}</Text>
                </View>
                <Badge label={item.reviewStatus === 'approved' ? 'Onaylandı' : 'İncelemede'} tone={item.reviewStatus === 'approved' ? 'success' : 'warning'} />
              </View>
              {item.reviewNote ? (
                <Text variant="caption" tone="muted" numberOfLines={3}>Not: {item.reviewNote}</Text>
              ) : null}
              {selectedId === item.id ? (
                <View style={styles.form}>
                  <Button
                    label="Eğitimi aç"
                    variant="secondary"
                    size="md"
                    leadingIcon="book-outline"
                    disabled={review.isPending}
                    onPress={() => router.push({ pathname: '/studio/[courseId]', params: { courseId: item.id } })}
                    testID={`review-inspect-${item.id}`}
                  />
                  <TextField
                    label="İnceleme notu"
                    accessibilityLabel="İnceleme notu"
                    helperText={item.reviewRevision !== undefined ? 'Düzeltme istemek için gerekçe yazın.' : undefined}
                    value={note}
                    onChangeText={setNote}
                    multiline
                  />
                  <View style={styles.actions}>
                    {item.reviewStatus === 'submitted' ? (
                      <Button
                        label="Onayla"
                        variant="secondary"
                        size="sm"
                        disabled={review.isPending}
                        onPress={() => submit(item.id, 'approve')}
                        accessibilityLabel={`${item.title} eğitimini onayla`}
                      />
                    ) : null}
                    {item.reviewStatus === 'submitted' ? (
                      <Button
                        label="Düzeltme iste"
                        variant="ghost"
                        size="sm"
                        disabled={review.isPending || (item.reviewRevision !== undefined && !note.trim())}
                        onPress={() => submit(item.id, 'request_changes')}
                      />
                    ) : null}
                    <Button
                      label="Yayınla"
                      variant="primary"
                      size="sm"
                      loading={review.isPending}
                      disabled={review.isPending || (item.reviewRevision !== undefined && item.reviewStatus !== 'approved')}
                      onPress={() => submit(item.id, 'publish')}
                      accessibilityLabel={`${item.title} eğitimini yayınla`}
                      testID={`review-publish-${item.id}`}
                    />
                  </View>
                  <Button label="Vazgeç" variant="ghost" size="sm" onPress={() => setSelectedId(null)} />
                </View>
              ) : (
                <Button
                  label="İncele"
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={() => {
                    review.reset();
                    setSelectedId(item.id);
                    setSelectedRevision(item.reviewRevision);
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
