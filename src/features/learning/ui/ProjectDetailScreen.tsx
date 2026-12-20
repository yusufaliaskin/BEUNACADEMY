import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeBottomInset } from '@/features/learning/ui/learningUiHelpers';
import type { AppError } from '@/contracts/errors';
import type { MiniProject } from '@/features/learning/domain/studentExtrasTypes';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useTheme } from '@/providers/ThemeProvider';
import { Badge, Button, Card, ErrorState, Header, Icon, Progress, Screen, Skeleton, Text } from '@/design-system/primitives';
import { BORDER_WIDTH, RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

const LEVELS: Record<string, string> = { beginner: 'Başlangıç', intermediate: 'Orta', advanced: 'İleri seviye' };

function CodeBlock({ code, language, testID }: { code: string; language: string; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={[styles.codeBlock, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
      <Text variant="label" tone="secondary">{language}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator tabIndex={0}>
        <Text selectable style={[styles.codeText, { color: colors.text.primary }]}>{code}</Text>
      </ScrollView>
    </View>
  );
}

export function ProjectDetailScreen({ slug }: { slug: string }) {
  const router = useRouter();
  const safeBottomInset = useSafeBottomInset();
  const queryClient = useQueryClient();
  const services = useOptionalAppServices();
  const { accountId, canAccessPersonalData } = usePersonalAccountScope();
  const { colors } = useTheme();
  const repo = services?.miniProjects ?? null;
  const [checkedOverride, setCheckedOverride] = useState<{ projectId: string; indexes: readonly number[] } | null>(null);
  const [showSolution, setShowSolution] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  const query = useQuery<MiniProject, AppError>({
    queryKey: ['account', accountId ?? 'anonymous', 'mini-projects', 'detail', slug],
    enabled: Boolean(repo && canAccessPersonalData && accountId && slug),
    queryFn: async () => {
      const result = await repo!.get(slug);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  const project = query.data ?? null;

  const save = useMutation({
    mutationFn: async (input: { checkedIndexes: readonly number[]; completed: boolean }) => {
      const result = await repo!.saveProgress(project!.id, input);
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: async () => {
      setMessage('İlerleme kaydedildi.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['mini-projects'] }),
      ]);
    },
    onError: (error: AppError) => setMessage(error.safeMessage),
  });

  const showProjectSkeleton = useDelayedLoading(query.isLoading);

  const header = <Header title="Mini Proje" centerTitle showBack onBack={() => safeBack(router, '/projects')} />;

  if (!repo || !canAccessPersonalData || !accountId) {
    return <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} testID="project-detail-screen">{header}<ErrorState message="Mini proje ilerlemesi için giriş yapmanız gerekiyor." /></Screen>;
  }
  if (showProjectSkeleton) {
    return <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} testID="project-detail-screen">{header}<Skeleton height={140} radius={RADIUS.card} /><Skeleton height={220} radius={RADIUS.card} /></Screen>;
  }
  if (query.error || !project) {
    const isNotFound = !query.error || query.error.code === 'NOT_FOUND';
    return (
      <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} testID="project-detail-screen">
        {header}
        <ErrorState
          title={isNotFound ? 'Proje bulunamadı' : 'Proje yüklenemedi'}
          message={query.error?.safeMessage ?? 'Proje açılamadı.'}
          onRetry={isNotFound ? undefined : () => void query.refetch()}
        />
      </Screen>
    );
  }

  const checked = checkedOverride && checkedOverride.projectId === project.id
    ? checkedOverride.indexes
    : project.progress.checkedIndexes;
  const allChecked = project.checklist.length > 0 && checked.length === project.checklist.length;
  const progressPercent = project.checklist.length === 0 ? 0 : Math.round((checked.length * 100) / project.checklist.length);

  const toggleItem = (index: number) => {
    const next = checked.includes(index) ? checked.filter((value) => value !== index) : [...checked, index].sort((a, b) => a - b);
    setCheckedOverride({ projectId: project.id, indexes: next });
    setMessage(null);
    save.mutate({ checkedIndexes: next, completed: false });
  };

  return (
    <Screen scroll maxWidth="reading" safeBottomInset={safeBottomInset} testID="project-detail-screen">
      {header}
      <Card elevated style={styles.hero}>
        <View style={styles.rowBetween}>
          <Badge label={LEVELS[project.level] ?? project.level} tone="neutral" />
          <Text variant="caption" tone="secondary" tabular>~{project.estimatedMinutes} dk</Text>
        </View>
        <Text variant="pageTitle">{project.title}</Text>
        <Text variant="body" tone="secondary">{project.description}</Text>
        {project.progress.completed ? (
          <View style={[styles.completedBanner, { backgroundColor: colors.successSubtle, borderColor: colors.success }]}>
            <Icon name="checkmark-circle" size={18} tone="success" />
            <Text variant="label" tone="success">Kendi beyanınızla tamamlandı</Text>
          </View>
        ) : null}
      </Card>

      <Card style={styles.section}>
        <Progress value={progressPercent} label="Tamamlanma kontrol listesi" showPercent testID="project-progress" />
        <Text variant="bodySmall" tone="secondary">{checked.length}/{project.checklist.length} madde işaretlendi</Text>
      </Card>

      {project.goals.length > 0 ? (
        <Card style={styles.section}>
          <Text variant="cardTitle">Öğrenme hedefleri</Text>
          {project.goals.map((goal) => <Text key={goal} variant="body" tone="secondary">• {goal}</Text>)}
        </Card>
      ) : null}

      {project.requirements.length > 0 ? (
        <Card style={styles.section}>
          <Text variant="cardTitle">Gereksinimler</Text>
          {project.requirements.map((item) => <Text key={item} variant="body" tone="secondary">• {item}</Text>)}
        </Card>
      ) : null}

      {project.steps.length > 0 ? (
        <Card style={styles.section} testID="project-step-work">
          <View style={styles.rowBetween}>
            <Text variant="cardTitle">Adım adım çalışma</Text>
            <Badge label={`İnceleme: Adım ${Math.min(stepIndex + 1, project.steps.length)} / ${project.steps.length}`} />
          </View>
          <Text variant="bodySmall" tone="secondary">
            Adım konumu yalnızca inceleme sırasıdır; tamamlanma yukarıdaki kontrol listesine göre hesaplanır.
          </Text>
          {(() => {
            const step = project.steps[Math.min(stepIndex, project.steps.length - 1)]!;
            return (
              <View style={[styles.step, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]} testID={`project-step-${stepIndex}`}>
                <View style={[styles.stepBadge, { backgroundColor: colors.brand.soft }]}>
                  <Text variant="label" tone="primary" tabular>{String(stepIndex + 1).padStart(2, '0')}</Text>
                </View>
                <View style={styles.flex1}>
                  <Text variant="cardTitle">{step.title}</Text>
                  <Text variant="bodySmall" tone="secondary">{step.description}</Text>
                </View>
              </View>
            );
          })()}
          <View style={styles.stepNav}>
            <Button
              label="Önceki"
              variant="secondary"
              size="md"
              leadingIcon="chevron-back"
              disabled={stepIndex === 0}
              onPress={() => setStepIndex((index) => Math.max(0, index - 1))}
              testID="project-step-prev"
              style={styles.flex1}
            />
            <Button
              label={stepIndex >= project.steps.length - 1 ? 'Son adım' : 'Sonraki'}
              variant="primary"
              size="md"
              trailingIcon={stepIndex >= project.steps.length - 1 ? undefined : 'chevron-forward'}
              disabled={stepIndex >= project.steps.length - 1}
              onPress={() => setStepIndex((index) => Math.min(project.steps.length - 1, index + 1))}
              testID="project-step-next"
              style={styles.flex1}
            />
          </View>
        </Card>
      ) : null}

      <Card style={styles.section}>
        <Text variant="cardTitle">Başlangıç kodu</Text>
        <CodeBlock code={project.starterCode} language={project.starterLanguage} testID="project-starter-code" />
      </Card>

      {project.hints.length > 0 ? (
        <Card style={styles.section}>
          <Text variant="cardTitle">İpuçları</Text>
          {project.hints.map((hint, index) => (
            <View key={`${hint}-${index}`} style={styles.hintRow}>
              <Icon name="bulb-outline" size={16} tone="warning" />
              <Text variant="bodySmall" tone="secondary" style={styles.flex1}>{hint}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      <Card style={styles.section}>
        <Text variant="cardTitle">Beklenen çıktı</Text>
        <Text variant="body" tone="secondary">{project.expectedOutput}</Text>
      </Card>

      <Card style={styles.section}>
        <Text variant="cardTitle">Örnek çözüm</Text>
        <Text variant="caption" tone="secondary">
          Çözümü ancak kendi denemenizden sonra açın; kopyalamak öğrenmeyi azaltır.
        </Text>
        <Button
          label={showSolution ? 'Çözümü gizle' : 'Örnek çözümü göster'}
          variant="secondary"
          size="md"
          onPress={() => setShowSolution((value) => !value)}
          testID="project-toggle-solution"
        />
        {showSolution && project.solutionCode ? (
          <CodeBlock
            code={project.solutionCode}
            language={project.solutionLanguage ?? 'text'}
            testID="project-solution-code"
          />
        ) : null}
      </Card>

      <Card style={styles.section} testID="project-checklist">
        <Text variant="cardTitle">Tamamlanma kontrol listesi</Text>
        {project.checklist.map((item, index) => {
          const isChecked = checked.includes(index);
          return (
            <Pressable
              key={`${item}-${index}`}
              onPress={() => toggleItem(index)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isChecked }}
              aria-checked={isChecked}
              accessibilityLabel={item}
              style={({ pressed }) => [
                styles.checkRow,
                {
                  borderColor: isChecked ? colors.success : colors.border.subtle,
                  backgroundColor: isChecked ? colors.successSubtle : colors.surface,
                  minHeight: Math.max(48, getMinTouchTarget()),
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
              testID={`project-check-${index}`}
            >
              <Icon name={isChecked ? 'checkmark-circle' : 'ellipse-outline'} size={20} tone={isChecked ? 'success' : 'muted'} />
              <Text variant="body" style={styles.flex1}>{item}</Text>
            </Pressable>
          );
        })}
        {message ? <Text variant="bodySmall" tone={save.isError ? 'danger' : 'secondary'} accessibilityLiveRegion="polite">{message}</Text> : null}
        {project.progress.completed ? (
          <Button
            label="Tamamlamayı geri al"
            variant="ghost"
            size="md"
            loading={save.isPending}
            onPress={() => {
              setCheckedOverride({ projectId: project.id, indexes: checked });
              save.mutate({ checkedIndexes: checked, completed: false });
            }}
          />
        ) : (
          <Button
            label="Projeyi tamamladım"
            variant="primary"
            size="lg"
            fullWidth
            disabled={!allChecked || save.isPending}
            loading={save.isPending}
            onPress={() => save.mutate({ checkedIndexes: checked, completed: true })}
            testID="project-complete"
          />
        )}
        <Text variant="caption" tone="muted">
          Bu işaret yalnızca kendi beyanınızdır; otomatik kod doğrulaması veya puan değildir.
        </Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { gap: SPACING.md },
  section: { gap: SPACING.sm },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  completedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.thin,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.hairline,
  },
  stepBadge: {
    minWidth: 32,
    height: 32,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
  },
  hintRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm },
  stepNav: { flexDirection: 'row', gap: SPACING.sm },
  codeBlock: { borderWidth: BORDER_WIDTH.thin, borderRadius: RADIUS.md, padding: SPACING.md, gap: SPACING.xs },
  codeText: { fontFamily: 'monospace', fontSize: 14, lineHeight: 21 },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: BORDER_WIDTH.thin,
    borderRadius: RADIUS.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  flex1: { flex: 1, minWidth: 0 },
});
