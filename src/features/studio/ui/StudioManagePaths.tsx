import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { StudioLearningPath } from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import {
  Badge,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  ErrorState,
  ListRow,
  Segment,
  Skeleton,
  Switch,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout';
import {
  StudioSectionHeader,
  StudioStatusBanner,
} from '@/features/studio/ui/StudioPrimitives';

export interface StudioManagePathsProps {
  repo: StudioAdminRepository;
}

export function StudioManagePaths({ repo }: StudioManagePathsProps) {
  const queryClient = useQueryClient();
  const { isMediumOrLarger } = useWindowSizeClass();

  const paths = useQuery<readonly StudioLearningPath[], AppError>({
    queryKey: ['studio', 'paths'],
    queryFn: async () => {
      const result = await repo.listPaths();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const courses = useQuery<readonly { id: string; title: string }[], AppError>({
    queryKey: ['studio', 'managed-courses-compact'],
    queryFn: async () => {
      const result = await repo.listManagedCourses();
      if (!result.ok) throw result.error;
      return result.data.map((course) => ({ id: course.id, title: course.title }));
    },
  });

  const [pathTitle, setPathTitle] = useState('');
  const [pathSlug, setPathSlug] = useState('');
  const [pathPurpose, setPathPurpose] = useState('');
  const [pathAudience, setPathAudience] = useState('');
  const [pathPrerequisites, setPathPrerequisites] = useState('');
  const [pathSkills, setPathSkills] = useState('');
  const [pathNextSteps, setPathNextSteps] = useState('');
  const [pathLevel, setPathLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('beginner');
  const [pathPublished, setPathPublished] = useState(false);
  const [pathCourseIds, setPathCourseIds] = useState<readonly string[]>([]);
  const [pathBusy, setPathBusy] = useState(false);
  const [pathMessage, setPathMessage] = useState<string | null>(null);
  const [pathMessageTone, setPathMessageTone] = useState<'info' | 'success' | 'danger'>('info');

  const savePath = async () => {
    if (pathBusy) return;
    if (!pathTitle.trim() || !/^[a-z0-9-]{2,80}$/.test(pathSlug.trim().toLowerCase()) || pathCourseIds.length === 0) {
      setPathMessage('Başlık, geçerli kısa ad ve en az bir kurs girin.');
      setPathMessageTone('danger');
      return;
    }
    setPathBusy(true);
    setPathMessage(null);
    try {
      const result = await repo.savePath({
        title: pathTitle.trim(),
        slug: pathSlug.trim().toLowerCase(),
        level: pathLevel,
        published: pathPublished,
        courseIds: pathCourseIds,
        purpose: pathPurpose.trim(),
        audience: pathAudience.trim(),
        prerequisites: pathPrerequisites.split(',').map((item) => item.trim()).filter(Boolean),
        skills: pathSkills.split(',').map((item) => item.trim()).filter(Boolean),
        nextSteps: pathNextSteps.trim(),
      });
      if (!result.ok) {
        setPathMessage(result.error.safeMessage);
        setPathMessageTone('danger');
        return;
      }
      setPathMessage('Öğrenme yolu kaydedildi.');
      setPathMessageTone('success');
      setPathTitle('');
      setPathSlug('');
      setPathCourseIds([]);
      setPathPublished(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'paths'] }),
        queryClient.invalidateQueries({ queryKey: ['learning-paths'] }),
      ]);
    } finally {
      setPathBusy(false);
    }
  };

  return (
    <View style={styles.section}>
      <Card style={styles.card}>
        <StudioSectionHeader
          title="Öğrenme Yolu Oluştur"
          subtitle="Seçilen kurslar sırayla öğrenme yoluna eklenir."
        />
        <View style={styles.form}>
          <View style={isMediumOrLarger ? styles.twoColRow : styles.form}>
            <TextField
              label="Yol başlığı"
              value={pathTitle}
              onChangeText={setPathTitle}
              maxLength={200}
              containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
            />
            <TextField
              label="Kısa ad (slug)"
              value={pathSlug}
              onChangeText={setPathSlug}
              autoCapitalize="none"
              maxLength={80}
              containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
            />
          </View>
          <View style={styles.fieldGroup}>
            <Text variant="label">Seviye</Text>
            <Segment
              options={[
                { value: 'beginner', label: 'Başlangıç' },
                { value: 'intermediate', label: 'Orta' },
                { value: 'advanced', label: 'İleri seviye' },
              ]}
              value={pathLevel}
              onChange={setPathLevel}
            />
          </View>
          <View style={styles.fieldGroup}>
            <Text variant="label">
              Kurslar ({pathCourseIds.length} seçili)
            </Text>
            <View style={styles.chipRow}>
              {(courses.data ?? []).map((course) => {
                const selected = pathCourseIds.includes(course.id);
                return (
                  <Chip
                    key={course.id}
                    label={course.title}
                    selected={selected}
                    onPress={() =>
                      setPathCourseIds((previous) =>
                        selected
                          ? previous.filter((id) => id !== course.id)
                          : [...previous, course.id],
                      )
                    }
                  />
                );
              })}
            </View>
          </View>
          <TextField
            label="Amaç"
            value={pathPurpose}
            onChangeText={setPathPurpose}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            maxLength={500}
          />
          <TextField label="Kimler için" value={pathAudience} onChangeText={setPathAudience} maxLength={500} />
          <TextField label="Ön koşullar (virgülle)" value={pathPrerequisites} onChangeText={setPathPrerequisites} />
          <TextField label="Kazanılacak beceriler (virgülle)" value={pathSkills} onChangeText={setPathSkills} />
          <TextField
            label="Sonraki adım"
            value={pathNextSteps}
            onChangeText={setPathNextSteps}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            maxLength={500}
          />
          <Switch label="Yayında" value={pathPublished} onValueChange={setPathPublished} />
          {pathMessage ? <StudioStatusBanner message={pathMessage} tone={pathMessageTone} /> : null}
          <Button
            label="Yolu Kaydet"
            variant="primary"
            size="lg"
            fullWidth
            loading={pathBusy}
            disabled={pathBusy}
            onPress={() => void savePath()}
            testID="studio-save-path"
          />
        </View>
      </Card>

      {paths.isLoading ? (
        <Card style={styles.card}>
          <Skeleton height={56} />
          <Skeleton height={56} />
        </Card>
      ) : paths.error ? (
        <ErrorState message={paths.error.safeMessage} onRetry={() => void paths.refetch()} />
      ) : paths.data && paths.data.length > 0 ? (
        <Card style={styles.card}>
          <StudioSectionHeader
            title="Mevcut Öğrenme Yolları"
            trailing={<Badge label={`${paths.data.length} yol`} tone="neutral" />}
          />
          {paths.data.map((path, index) => (
            <View key={path.id}>
              {index > 0 ? <Divider /> : null}
              <ListRow
                title={path.title}
                subtitle={`/${path.slug} · ${path.courses.length} kurs · ~${Math.round(path.estimatedMinutes / 60)} saat`}
                trailing={
                  <Badge
                    label={path.published ? 'Yayında' : 'Taslak'}
                    tone={path.published ? 'success' : 'warning'}
                  />
                }
              />
            </View>
          ))}
        </Card>
      ) : (
        <EmptyState title="Yol yok" description="İlk öğrenme yolunu yukarıdan oluşturun." icon="map-outline" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACING.md },
  card: { gap: SPACING.md },
  form: { gap: SPACING.md },
  fieldGroup: { gap: SPACING.xs },
  twoColRow: { flexDirection: 'row', gap: SPACING.md },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  flex1: { flex: 1, minWidth: 0 },
});
