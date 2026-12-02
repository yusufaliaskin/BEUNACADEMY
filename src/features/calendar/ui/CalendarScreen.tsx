import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { IanaTimezone, SaveStudyPlanInput, StudyPlanEvent, UserId } from '@/contracts/models';
import { SupabaseCalendarRepository } from '@/features/calendar/data/supabaseCalendarRepository';
import {
  useDeleteStudyPlan,
  useSaveStudyPlan,
  useStudyPlans,
} from '@/features/calendar/hooks/useCalendar';
import { TR_STRINGS } from '@/localization';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Header,
  ListRow,
  OfflineBanner,
  Screen,
  Segment,
  Skeleton,
  Text,
} from '@/design-system/primitives';
import { StudyPlanSheet } from './StudyPlanSheet';

const VIEW_OPTIONS = [
  { value: 'day', label: 'Gün' },
  { value: 'week', label: 'Hafta' },
] as const;

export interface CalendarScreenProps {
  readonly calendarRepo?: SupabaseCalendarRepository;
  readonly accountId?: UserId | null;
  readonly timezone?: IanaTimezone;
  readonly isOffline?: boolean;
  readonly pendingOutboxCount?: number;
}

export function CalendarScreen({
  calendarRepo,
  accountId: accountIdProp,
  timezone = 'Europe/Istanbul',
  isOffline = false,
  pendingOutboxCount = 0,
}: CalendarScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const { session } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);

  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => calendarRepo ?? appServices?.calendar ?? new SupabaseCalendarRepository(),
    [calendarRepo, appServices],
  );
  const [viewMode, setViewMode] = useState<'day' | 'week'>('week');

  const { fromUtc, toUtc } = useMemo(() => {
    const now = new Date();
    const start = new Date(now);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + (viewMode === 'day' ? 1 : 7));
    return {
      fromUtc: start.toISOString(),
      toUtc: end.toISOString(),
    };
  }, [viewMode]);

  const plansQuery = useStudyPlans(repo, accountId, fromUtc, toUtc);
  const saveMutation = useSaveStudyPlan(repo, accountId);
  const deleteMutation = useDeleteStudyPlan(repo, accountId);

  const [sheetVisible, setSheetVisible] = useState(false);
  const [editingPlan, setEditingPlan] = useState<StudyPlanEvent | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const handleOpenCreate = () => {
    setEditingPlan(null);
    setSheetError(null);
    setSheetVisible(true);
  };

  const handleOpenEdit = (plan: StudyPlanEvent) => {
    setEditingPlan(plan);
    setSheetError(null);
    setSheetVisible(true);
  };

  const handleSavePlan = async (input: SaveStudyPlanInput) => {
    setSheetError(null);
    try {
      await saveMutation.mutateAsync(input);
      setSheetVisible(false);
    } catch (error) {
      const safeMessage =
        error && typeof error === 'object' && 'safeMessage' in error
          ? String((error as { safeMessage: string }).safeMessage)
          : 'Plan kaydedilemedi.';
      setSheetError(safeMessage);
    }
  };

  const handleDeletePlan = async (plan: StudyPlanEvent) => {
    setSheetError(null);
    try {
      await deleteMutation.mutateAsync({
        id: plan.id,
        expectedRevision: plan.revision,
        operationId: `op-del-${Date.now()}`,
      });
      setSheetVisible(false);
    } catch (error) {
      const safeMessage =
        error && typeof error === 'object' && 'safeMessage' in error
          ? String((error as { safeMessage: string }).safeMessage)
          : 'Plan silinemedi.';
      setSheetError(safeMessage);
    }
  };

  return (
    <Screen scroll contentStyle={styles.container} testID="calendar-screen">
      <Header
        title="Çalışma Takvimi"
        subtitle={`Saat dilimi: ${timezone}`}
        showBack
        onBack={() => router.back()}
      />

      <OfflineBanner visible={isOffline} />

      {pendingOutboxCount > 0 ? (
        <View
          accessibilityRole="alert"
          style={[
            styles.pendingBanner,
            {
              backgroundColor: colors.infoSubtle,
              borderColor: colors.info,
              borderRadius: RADIUS.md,
            },
          ]}
        >
          <Text variant="caption" tone="info">
            {TR_STRINGS.common.storedSyncPending} ({pendingOutboxCount})
          </Text>
        </View>
      ) : null}

      <View style={styles.controlsRow}>
        <Segment options={VIEW_OPTIONS} value={viewMode} onChange={setViewMode} />
        <Button label="Yeni Plan Ekle" variant="primary" size="md" onPress={handleOpenCreate} />
      </View>

      {plansQuery.isLoading ? (
        <Card style={styles.card}>
          <Skeleton height={24} width="70%" />
          <Skeleton height={24} width="60%" />
        </Card>
      ) : plansQuery.isError ? (
        <ErrorState
          message={plansQuery.error.safeMessage}
          onRetry={() => void plansQuery.refetch()}
        />
      ) : (plansQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="Planlanmış çalışma yok"
          description="Seçili dönem için yeni bir çalışma oturumu ekleyebilirsiniz."
          actionLabel="Yeni Plan Ekle"
          onAction={handleOpenCreate}
        />
      ) : (
        <Card style={styles.card}>
          {(plansQuery.data ?? []).map((plan) => (
            <ListRow
              key={plan.id}
              title={plan.title}
              subtitle={`${plan.durationMinutes} dk · ${plan.startsAtUtc}`}
              trailing={
                <Badge
                  label={
                    plan.status === 'completed'
                      ? 'Tamamlandı'
                      : plan.status === 'cancelled'
                        ? 'İptal'
                        : 'Planlandı'
                  }
                  tone={
                    plan.status === 'completed'
                      ? 'success'
                      : plan.status === 'cancelled'
                        ? 'neutral'
                        : 'accent'
                  }
                />
              }
              onPress={() => handleOpenEdit(plan)}
            />
          ))}
        </Card>
      )}

      <StudyPlanSheet
        visible={sheetVisible}
        initialPlan={editingPlan}
        timezone={timezone}
        saving={saveMutation.isPending || deleteMutation.isPending}
        conflictOrError={sheetError}
        onSave={handleSavePlan}
        onDelete={handleDeletePlan}
        onClose={() => setSheetVisible(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.lg,
  },
  pendingBanner: {
    borderWidth: 1,
    padding: SPACING.md,
  },
  controlsRow: {
    gap: SPACING.md,
  },
  card: {
    gap: SPACING.sm,
  },
});
