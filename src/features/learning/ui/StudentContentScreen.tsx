import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useQuery } from '@tanstack/react-query';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import type { AppError } from '@/contracts/errors';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Card, EmptyState, ErrorState, Header, Screen, Skeleton, Text } from '@/design-system/primitives';
import { listStudentHighlights, listStudentNotes, type StudentHighlight, type StudentNote } from '../data/studentContentRepository';
import { getLanguage, localeTag } from '@/localization/languageStore';

export function StudentContentScreen({ mode }: { readonly mode: 'notes' | 'highlights' }) {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const isNotes = mode === 'notes';
  const notesQuery = useQuery<readonly StudentNote[], AppError>({
    queryKey: ['account', accountId ?? 'anonymous', 'student-content', 'notes'],
    enabled: canAccessPersonalData && Boolean(accountId) && isNotes,
    staleTime: 30_000,
    queryFn: listStudentNotes,
  });
  const highlightsQuery = useQuery<readonly StudentHighlight[], AppError>({
    queryKey: ['account', accountId ?? 'anonymous', 'student-content', 'highlights'],
    enabled: canAccessPersonalData && Boolean(accountId) && !isNotes,
    staleTime: 30_000,
    queryFn: listStudentHighlights,
  });
  const query = isNotes ? notesQuery : highlightsQuery;
  const showContentSkeleton = useDelayedLoading(query.isLoading);
  const items: readonly (StudentNote | StudentHighlight)[] = isNotes
    ? (notesQuery.data ?? [])
    : (highlightsQuery.data ?? []);

  return (
    <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} contentStyle={styles.container} testID={`student-${mode}-screen`}>
      <Header title={isNotes ? 'Ders Notlarım' : 'Vurgularım'} centerTitle showBack onBack={() => safeBack(router, '/profile')} />
      {!accountId ? (
        <ErrorState message={isNotes ? 'Notlarınızı görmek için oturum açın.' : 'Vurgularınızı görmek için oturum açın.'} />
      ) : showContentSkeleton ? (
        <View style={styles.list}>
          <Skeleton height={88} radius={RADIUS.card} />
          <Skeleton height={88} radius={RADIUS.card} />
          <Skeleton height={88} radius={RADIUS.card} />
        </View>
      ) : query.isError ? (
        <ErrorState message={query.error.safeMessage} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title={isNotes ? 'Ders notu yok' : 'Vurgu yok'}
          description={isNotes
            ? 'Ders okuyucuda kaydettiğiniz notlar burada listelenir.'
            : 'Ders okuyucuda uzun basarak oluşturduğunuz vurgular burada listelenir.'}
          icon={isNotes ? 'create-outline' : 'color-fill-outline'}
          testID={`student-${mode}-empty`}
        />
      ) : (
        <View style={styles.list}>
          {items.map((item) => (
            <Card
              key={item.id}
              style={styles.item}
              onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: item.lessonId } } as never)}
              testID={`student-${mode}-${item.id}`}
            >
              <Text variant="label" tone="accent" numberOfLines={1}>{item.lessonTitle ?? item.lessonId}</Text>
              <Text variant="body" numberOfLines={4}>{isNotes ? (item as { body: string }).body : (item as { snippet: string }).snippet}</Text>
              <Text variant="caption" tone="muted">
                {new Date(isNotes ? (item as { updatedAt: string }).updatedAt : (item as { createdAt: string }).createdAt).toLocaleDateString(localeTag(getLanguage()))}
              </Text>
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  list: { gap: SPACING.md },
  item: { gap: SPACING.xs },
});
