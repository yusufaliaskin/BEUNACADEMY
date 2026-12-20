import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AppError } from '@/contracts/errors';
import { Badge, Button, Card, EmptyState, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useAppServices } from '@/providers/AppServicesProvider';
import { CourseRevisionRepository } from '../data/courseRevisionRepository';
import { revisionQueueKey } from './CourseRevisionScreen';

export function CourseRevisionQueueScreen({ accountId, onBack, open }: {
  accountId: string;
  onBack: () => void;
  open: (courseId: string, revision: number) => void;
}) {
  const { accountScope } = useAppServices();
  const { isMediumOrLarger } = useWindowSizeClass();
  const queue = useQuery({
    queryKey: revisionQueueKey(accountId),
    queryFn: () => new CourseRevisionRepository(accountId, accountScope).listReviews(),
  });
  const renderQueueItem = (item: { courseId: string; revision: number; title?: string | null; status: string }) => (
    <Card key={`${item.courseId}/${item.revision}`} style={styles.stack}>
      <Text variant="cardTitle">{item.title || item.courseId}</Text>
      <Badge label={item.status === 'approved' ? 'Yayın bekliyor' : 'İnceleme bekliyor'} tone="neutral" />
      <Text variant="caption" tone="secondary">Revizyon {item.revision}</Text>
      <Button label="Revizyonu aç" variant="secondary" size="sm"
        accessibilityLabel={`${item.title || item.courseId} revizyon ${item.revision} aç`}
        onPress={() => open(item.courseId, item.revision)} />
    </Card>
  );
  return (
    <Screen scroll contentStyle={styles.stack} testID="studio-revision-review-queue">
      <Header title="Revizyon İncelemeleri" showBack onBack={onBack} />
      {queue.isLoading && <Skeleton height={84} />}
      {queue.error && <ErrorState message={queue.error instanceof AppError ? queue.error.safeMessage : 'Revizyonlar yüklenemedi.'}
        onRetry={() => void queue.refetch()} />}
      {queue.data?.length === 0 && <EmptyState title="İncelenecek revizyon yok" icon="checkmark-done-outline" />}
      {queue.data && queue.data.length > 0 ? (
        isMediumOrLarger && queue.data.length > 1 ? (() => {
          const pairs: [typeof queue.data[number], typeof queue.data[number] | null][] = [];
          for (let i = 0; i < queue.data.length; i += 2) {
            pairs.push([queue.data[i]!, queue.data[i + 1] ?? null]);
          }
          return (
            <View style={styles.grid}>
              {pairs.map(([left, right]) => (
                <View key={`${left.courseId}/${left.revision}`} style={styles.gridRow}>
                  <View style={styles.gridCell}>{renderQueueItem(left)}</View>
                  <View style={styles.gridCell}>{right ? renderQueueItem(right) : null}</View>
                </View>
              ))}
            </View>
          );
        })() : queue.data.map((item) => renderQueueItem(item))
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACING.md },
  grid: { gap: SPACING.md },
  gridRow: { flexDirection: 'row', gap: SPACING.md, alignItems: 'stretch' },
  gridCell: { flex: 1, minWidth: 0 },
});
