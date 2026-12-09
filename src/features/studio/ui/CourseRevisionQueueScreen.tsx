import React from 'react';
import { StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AppError } from '@/contracts/errors';
import { EmptyState, ErrorState, Header, ListRow, Screen, Skeleton } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useAppServices } from '@/providers/AppServicesProvider';
import { CourseRevisionRepository } from '../data/courseRevisionRepository';
import { revisionQueueKey } from './CourseRevisionScreen';

export function CourseRevisionQueueScreen({ accountId, onBack, open }: {
  accountId: string;
  onBack: () => void;
  open: (courseId: string, revision: number) => void;
}) {
  const { accountScope } = useAppServices();
  const queue = useQuery({
    queryKey: revisionQueueKey(accountId),
    queryFn: () => new CourseRevisionRepository(accountId, accountScope).listReviews(),
  });
  return (
    <Screen scroll contentStyle={styles.stack} testID="studio-revision-review-queue">
      <Header title="Revizyon İncelemeleri" showBack onBack={onBack} />
      {queue.isLoading && <Skeleton height={84} />}
      {queue.error && <ErrorState message={queue.error instanceof AppError ? queue.error.safeMessage : 'Revizyonlar yüklenemedi.'}
        onRetry={() => void queue.refetch()} />}
      {queue.data?.length === 0 && <EmptyState title="İncelenecek revizyon yok" icon="checkmark-done-outline" />}
      {queue.data?.map((item) => <ListRow key={`${item.courseId}/${item.revision}`} title={item.title || item.courseId}
        subtitle={item.status === 'approved' ? 'Yayın bekliyor' : 'İnceleme bekliyor'}
        onPress={() => open(item.courseId, item.revision)} />)}
    </Screen>
  );
}

const styles = StyleSheet.create({ stack: { gap: SPACING.md } });
