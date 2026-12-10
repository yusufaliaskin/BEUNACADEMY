import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { StudioMiniProject } from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import {
  Badge,
  Button,
  Card,
  Chip,
  Dialog,
  EmptyState,
  ErrorState,
  Skeleton,
  Switch,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout';
import {
  STUDIO_MULTILINE_WRAPPER,
  StudioSectionHeader,
  StudioStatusBanner,
} from '@/features/studio/ui/StudioPrimitives';

export interface StudioManageProjectsProps {
  repo: StudioAdminRepository;
}

export function StudioManageProjects({ repo }: StudioManageProjectsProps) {
  const queryClient = useQueryClient();
  const { isMediumOrLarger, isNarrow } = useWindowSizeClass();

  const courses = useQuery<readonly { id: string; title: string }[], AppError>({
    queryKey: ['studio', 'managed-courses-compact'],
    queryFn: async () => {
      const result = await repo.listManagedCourses();
      if (!result.ok) throw result.error;
      return result.data.map((course) => ({ id: course.id, title: course.title }));
    },
  });

  const projects = useQuery<readonly StudioMiniProject[], AppError>({
    queryKey: ['studio', 'projects'],
    queryFn: async () => {
      const result = await repo.listProjects();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [projectCourseId, setProjectCourseId] = useState<string | null>(null);
  const [projectTitle, setProjectTitle] = useState('');
  const [projectSlug, setProjectSlug] = useState('');
  const [projectMinutes, setProjectMinutes] = useState('60');
  const [projectDescription, setProjectDescription] = useState('');
  const [projectGoals, setProjectGoals] = useState('');
  const [projectRequirements, setProjectRequirements] = useState('');
  const [projectSteps, setProjectSteps] = useState('');
  const [projectHints, setProjectHints] = useState('');
  const [projectExpected, setProjectExpected] = useState('');
  const [projectSolution, setProjectSolution] = useState('');
  const [projectChecklist, setProjectChecklist] = useState('');
  const [projectStarter, setProjectStarter] = useState('');
  const [projectPublished, setProjectPublished] = useState(false);
  const [projectBusy, setProjectBusy] = useState(false);
  const [projectMessage, setProjectMessage] = useState<string | null>(null);
  const [projectMessageTone, setProjectMessageTone] = useState<'info' | 'success' | 'danger'>('info');
  const [confirmToggle, setConfirmToggle] = useState<StudioMiniProject | null>(null);

  const resetProjectForm = () => {
    setEditingProjectId(null);
    setProjectTitle('');
    setProjectSlug('');
    setProjectMinutes('60');
    setProjectDescription('');
    setProjectGoals('');
    setProjectRequirements('');
    setProjectSteps('');
    setProjectHints('');
    setProjectExpected('');
    setProjectSolution('');
    setProjectChecklist('');
    setProjectStarter('');
    setProjectPublished(false);
  };

  const saveProject = async () => {
    if (projectBusy) return;
    const checklist = projectChecklist.split('\n').map((line) => line.trim()).filter(Boolean);
    if (!projectCourseId || !projectTitle.trim() || !/^[a-z0-9-]{2,80}$/.test(projectSlug.trim().toLowerCase()) || checklist.length === 0) {
      setProjectMessage('Kurs, başlık, geçerli kısa ad ve en az bir kontrol maddesi girin.');
      setProjectMessageTone('danger');
      return;
    }
    setProjectBusy(true);
    setProjectMessage(null);
    try {
      const steps = projectSteps
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [stepTitle = '', stepDesc = ''] = line.split('|').map((part) => part.trim());
          return { title: stepTitle, description: stepDesc };
        })
        .filter((step) => step.title || step.description);
      const result = await repo.saveProject({
        ...(editingProjectId ? { projectId: editingProjectId } : {}),
        courseId: projectCourseId,
        title: projectTitle.trim(),
        slug: projectSlug.trim().toLowerCase(),
        description: projectDescription.trim(),
        level: 'beginner',
        estimatedMinutes: Math.max(5, Math.min(2400, Number.parseInt(projectMinutes, 10) || 60)),
        goals: projectGoals.split('\n').map((line) => line.trim()).filter(Boolean),
        requirements: projectRequirements.split('\n').map((line) => line.trim()).filter(Boolean),
        steps,
        hints: projectHints.split('\n').map((line) => line.trim()).filter(Boolean),
        expectedOutput: projectExpected.trim(),
        solutionCode: projectSolution,
        checklist,
        starterCode: projectStarter,
        starterLanguage: 'text',
        published: projectPublished,
      });
      if (!result.ok) {
        setProjectMessage(result.error.safeMessage);
        setProjectMessageTone('danger');
        return;
      }
      setProjectMessage(editingProjectId ? 'Mini proje güncellendi.' : 'Mini proje kaydedildi.');
      setProjectMessageTone('success');
      resetProjectForm();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'projects'] }),
        queryClient.invalidateQueries({ queryKey: ['mini-projects'] }),
      ]);
    } finally {
      setProjectBusy(false);
    }
  };

  const toggleProjectPublished = async (project: StudioMiniProject) => {
    if (projectBusy) return;
    setProjectBusy(true);
    setProjectMessage(null);
    try {
      const result = await repo.setProjectPublished(project.id, !project.published);
      if (!result.ok) {
        setProjectMessage(result.error.safeMessage);
        setProjectMessageTone('danger');
        return;
      }
      setProjectMessage(project.published ? 'Mini proje arşivlendi.' : 'Mini proje yayınlandı.');
      setProjectMessageTone('success');
      await queryClient.invalidateQueries({ queryKey: ['studio', 'projects'] });
    } finally {
      setProjectBusy(false);
    }
  };

  return (
    <View style={styles.section}>
      <Card style={styles.card}>
        <StudioSectionHeader
          title={editingProjectId ? 'Mini Projeyi Düzenle' : 'Yeni Mini Proje'}
          subtitle="Bağlı kursu seçip kontrol listesini satır satır tanımlayın."
        />
        <View style={styles.form}>
          <View style={styles.fieldGroup}>
            <Text variant="label">Bağlı kurs</Text>
            <View style={styles.chipRow}>
              {(courses.data ?? []).map((course) => (
                <Chip
                  key={course.id}
                  label={course.title}
                  selected={projectCourseId === course.id}
                  onPress={() => setProjectCourseId(course.id)}
                />
              ))}
            </View>
          </View>
          <View style={isMediumOrLarger ? styles.twoColRow : styles.form}>
            <TextField
              label="Proje başlığı"
              value={projectTitle}
              onChangeText={setProjectTitle}
              maxLength={200}
              containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
            />
            <TextField
              label="Kısa ad (slug)"
              value={projectSlug}
              onChangeText={setProjectSlug}
              autoCapitalize="none"
              maxLength={80}
              containerStyle={isMediumOrLarger ? styles.flex1 : undefined}
            />
          </View>
          <TextField
            label="Tahmini süre (dk)"
            value={projectMinutes}
            onChangeText={setProjectMinutes}
            keyboardType="number-pad"
            maxLength={4}
          />
          <TextField
            label="Açıklama"
            value={projectDescription}
            onChangeText={setProjectDescription}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
            maxLength={2000}
          />
          <TextField
            label="Öğrenme hedefleri (her satır bir hedef)"
            value={projectGoals}
            onChangeText={setProjectGoals}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
          />
          <TextField
            label="Gereksinimler (her satır bir madde)"
            value={projectRequirements}
            onChangeText={setProjectRequirements}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
          />
          <TextField
            label="Adımlar (Başlık | Açıklama)"
            value={projectSteps}
            onChangeText={setProjectSteps}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
          />
          <TextField
            label="İpuçları (her satır bir ipucu)"
            value={projectHints}
            onChangeText={setProjectHints}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
          />
          <TextField
            label="Beklenen çıktı"
            value={projectExpected}
            onChangeText={setProjectExpected}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.sm}
          />
          <TextField
            label="Örnek çözüm kodu"
            value={projectSolution}
            onChangeText={setProjectSolution}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
          />
          <TextField
            label="Tamamlanma kontrol listesi (her satır bir madde)"
            value={projectChecklist}
            onChangeText={setProjectChecklist}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
          />
          <TextField
            label="Başlangıç kodu"
            value={projectStarter}
            onChangeText={setProjectStarter}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
          />
          <Switch label="Yayında" value={projectPublished} onValueChange={setProjectPublished} />
          {projectMessage ? <StudioStatusBanner message={projectMessage} tone={projectMessageTone} /> : null}
          <Button
            label={editingProjectId ? 'Değişiklikleri Kaydet' : 'Projeyi Kaydet'}
            variant="primary"
            size="lg"
            fullWidth
            loading={projectBusy}
            disabled={projectBusy}
            onPress={() => void saveProject()}
            testID="studio-save-project"
          />
          {editingProjectId ? (
            <Button
              label="Düzenlemeyi Bırak"
              variant="ghost"
              size="md"
              fullWidth
              onPress={resetProjectForm}
            />
          ) : null}
        </View>
      </Card>

      {projects.isLoading ? (
        <Card style={styles.card}>
          <Skeleton height={64} />
          <Skeleton height={64} />
        </Card>
      ) : projects.error ? (
        <ErrorState message={projects.error.safeMessage} onRetry={() => void projects.refetch()} />
      ) : projects.data && projects.data.length > 0 ? (
        <View style={styles.listStack}>
          {projects.data.map((project) => (
            <Card key={project.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={styles.flex1}>
                  <Text variant="cardTitle" numberOfLines={2}>{project.title}</Text>
                  <Text variant="caption" tone="secondary" numberOfLines={1}>
                    {project.courseTitle} · {project.checklist.length} kontrol · ~{project.estimatedMinutes} dk
                  </Text>
                </View>
                <Badge
                  label={project.published ? 'Yayında' : 'Taslak'}
                  tone={project.published ? 'success' : 'warning'}
                />
              </View>
              <View style={[styles.actionRow, isNarrow ? styles.actionColumn : null]}>
                <Button
                  label="Düzenle"
                  variant="secondary"
                  size="md"
                  accessibilityLabel={`${project.title} düzenle`}
                  onPress={() => {
                    setEditingProjectId(project.id);
                    setProjectCourseId(project.courseId);
                    setProjectTitle(project.title);
                    setProjectSlug(project.slug);
                    setProjectMinutes(String(project.estimatedMinutes));
                    setProjectDescription(project.description);
                    setProjectGoals(project.goals.join('\n'));
                    setProjectRequirements(project.requirements.join('\n'));
                    setProjectSteps(project.steps.map((step) => `${step.title} | ${step.description}`).join('\n'));
                    setProjectHints(project.hints.join('\n'));
                    setProjectExpected(project.expectedOutput);
                    setProjectSolution(project.solutionCode);
                    setProjectChecklist(project.checklist.join('\n'));
                    setProjectStarter(project.starterCode);
                    setProjectPublished(project.published);
                  }}
                  style={styles.flexAction}
                />
                <Button
                  label={project.published ? 'Arşivle' : 'Yayınla'}
                  variant={project.published ? 'ghost' : 'secondary'}
                  size="md"
                  loading={projectBusy}
                  onPress={() => setConfirmToggle(project)}
                  accessibilityLabel={`${project.title} projesini ${project.published ? 'arşivle' : 'yayınla'}`}
                  style={styles.flexAction}
                />
              </View>
            </Card>
          ))}
        </View>
      ) : (
        <EmptyState title="Proje yok" description="İlk mini projeyi yukarıdan oluşturun." icon="hammer-outline" />
      )}

      <Dialog
        visible={confirmToggle !== null}
        title={confirmToggle?.published ? 'Mini Projeyi Arşivle' : 'Mini Projeyi Yayınla'}
        message={
          confirmToggle
            ? confirmToggle.published
              ? `"${confirmToggle.title}" proje listesinden kaldırılacak. Mevcut ilerlemeler korunur.`
              : `"${confirmToggle.title}" kullanıcılara görünür olacak.`
            : ''
        }
        confirmLabel={confirmToggle?.published ? 'Arşivle' : 'Yayınla'}
        destructive={Boolean(confirmToggle?.published)}
        onConfirm={() => {
          const target = confirmToggle;
          setConfirmToggle(null);
          if (target) void toggleProjectPublished(target);
        }}
        onCancel={() => setConfirmToggle(null)}
      />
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
  listStack: { gap: SPACING.md },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  actionRow: { flexDirection: 'row', gap: SPACING.sm },
  actionColumn: { flexDirection: 'column' },
  flexAction: { flex: 1 },
  flex1: { flex: 1, minWidth: 0 },
});
