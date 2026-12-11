import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { UserId } from '@/contracts/models';
import { Card, EmptyState, ErrorState, Header, ListRow, Screen, Skeleton, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { sanitizeLessonBlocks } from '@/features/learning/domain/lessonContent';
import { LessonBlockRenderer } from '@/features/learning/ui/LessonBlockRenderer';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import type { StudioCourseDetail } from '@/features/studio/data/studioTypes';
import { StudioCourseStatus, StudioStatusBanner } from './StudioPrimitives';

interface StudioCourseReviewPreviewProps {
  readonly detail: StudioCourseDetail;
  readonly repo: StudioAdminRepository;
  readonly accountId: UserId | null;
  readonly onBack: () => void;
}

export function StudioCourseReviewPreview({ detail, repo, accountId, onBack }: StudioCourseReviewPreviewProps) {
  const [lessonId, setLessonId] = useState<string | null>(null);
  const selectedLesson = detail.modules.flatMap((module) => module.lessons).find((lesson) => lesson.id === lessonId);
  const preview = useQuery({
    queryKey: ['account', accountId, 'studio', 'review-lesson', detail.course.id, detail.course.reviewRevision ?? null, lessonId],
    enabled: Boolean(selectedLesson),
    queryFn: async () => {
      if (!selectedLesson) return [];
      const result = await repo.getLessonEditor(selectedLesson.id);
      if (!result.ok) throw result.error;
      return sanitizeLessonBlocks(result.data.blocks.map((block, index) => ({
        id: block.id ?? `review-block-${index}`,
        lessonId: selectedLesson.id,
        position: index + 1,
        type: block.type,
        payload: block.payload,
      })));
    },
  });

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.stack} testID="studio-course-review-preview">
      <Header title={detail.course.title} showBack onBack={onBack} />
      <View style={styles.status}><StudioCourseStatus course={detail.course} /></View>
      <Text tone="secondary">Bu eğitim inceleme sırasında düzenlemeye kapalıdır.</Text>
      {detail.course.reviewNote ? <StudioStatusBanner message={detail.course.reviewNote} /> : null}
      {detail.course.description ? <Text>{detail.course.description}</Text> : null}
      {detail.outcomes?.length ? (
        <Card style={styles.stack}>
          <Text variant="sectionTitle" accessibilityRole="header">Öğrenme Hedefleri</Text>
          {detail.outcomes.map((outcome, index) => <Text key={index}>{outcome}</Text>)}
        </Card>
      ) : null}
      {detail.prerequisites?.length ? (
        <Card style={styles.stack}>
          <Text variant="sectionTitle" accessibilityRole="header">Ön Koşullar</Text>
          {detail.prerequisites.map((prerequisite, index) => <Text key={index}>{prerequisite}</Text>)}
        </Card>
      ) : null}
      {detail.modules.map((module) => (
        <Card key={module.id} style={styles.stack}>
          <Text variant="sectionTitle" accessibilityRole="header">{module.name}</Text>
          {module.lessons.map((lesson) => (
            <View key={lesson.id} style={styles.stack}>
              <ListRow
                title={lesson.title}
                accessibilityLabel={lesson.id === lessonId ? `${lesson.title}, önizleme açık` : lesson.title}
                onPress={() => setLessonId(lesson.id === lessonId ? null : lesson.id)}
              />
              {lesson.id === lessonId ? (
                preview.isLoading ? <Skeleton height={96} /> : preview.error ? (
                  <ErrorState message={(preview.error as AppError).safeMessage} onRetry={() => void preview.refetch()} />
                ) : preview.data?.length ? (
                  preview.data.map((block) => <LessonBlockRenderer key={block.id} block={block} />)
                ) : (
                  <Text tone="secondary">Bu dersin içerik bloğu yok.</Text>
                )
              ) : null}
            </View>
          ))}
        </Card>
      ))}
      {!detail.modules.length ? <EmptyState title="Henüz modül yok" icon="layers-outline" /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: SPACING.md },
  status: { flexDirection: 'row', flexWrap: 'wrap' },
});
