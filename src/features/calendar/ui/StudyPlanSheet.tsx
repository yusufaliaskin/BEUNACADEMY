import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { IanaTimezone, SaveStudyPlanInput, StudyPlanEvent, StudyPlanStatus } from '@/contracts/models';
import { validateStudyPlanInput } from '@/features/calendar/domain/calendarValidation';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import {
  BottomSheet,
  Button,
  SafeKeyboardContainer,
  Segment,
  Text,
  TextField,
} from '@/design-system/primitives';

const STATUS_OPTIONS = [
  { value: 'planned', label: 'Planlandı' },
  { value: 'completed', label: 'Tamamlandı' },
  { value: 'cancelled', label: 'İptal' },
] as const;

export interface StudyPlanSheetProps {
  readonly visible: boolean;
  readonly initialPlan: StudyPlanEvent | null;
  readonly timezone: IanaTimezone;
  readonly saving?: boolean;
  readonly conflictOrError?: string | null;
  readonly onSave: (input: SaveStudyPlanInput) => Promise<void>;
  readonly onDelete?: (plan: StudyPlanEvent) => Promise<void>;
  readonly onClose: () => void;
}

function StudyPlanForm({
  initialPlan,
  timezone,
  saving,
  conflictOrError,
  onSave,
  onDelete,
}: Omit<StudyPlanSheetProps, 'visible' | 'onClose'>) {
  const { colors } = useTheme();
  const [title, setTitle] = useState(initialPlan?.title ?? '');
  const [notes, setNotes] = useState(initialPlan?.notes ?? '');
  const [durationText, setDurationText] = useState(
    initialPlan ? String(initialPlan.durationMinutes) : '30',
  );
  const [startsAtUtc, setStartsAtUtc] = useState(
    initialPlan?.startsAtUtc ?? new Date().toISOString(),
  );
  const [status, setStatus] = useState<StudyPlanStatus>(initialPlan?.status ?? 'planned');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSave = async () => {
    if (saving) return;
    setLocalError(null);

    const parsedDuration = Number.parseInt(durationText, 10);
    const operationId = `op-plan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const validated = validateStudyPlanInput({
      id: initialPlan?.id,
      title,
      notes: notes.trim() ? notes.trim() : null,
      startsAtUtc,
      durationMinutes: parsedDuration,
      timezone,
      status,
      expectedRevision: initialPlan?.revision ?? 0,
      operationId,
    });

    if (!validated.ok) {
      setLocalError(validated.error.safeMessage);
      return;
    }

    await onSave(validated.data);
  };

  const displayError = conflictOrError ?? localError;

  return (
    <SafeKeyboardContainer>
      <View style={styles.form}>
        <TextField
          label="Plan Başlığı"
          accessibilityLabel="Plan Başlığı"
          value={title}
          onChangeText={setTitle}
          placeholder="Örn: Veri Yapıları Tekrarı"
        />
        <TextField
          label="Notlar"
          accessibilityLabel="Notlar"
          value={notes}
          onChangeText={setNotes}
          multiline
        />
        <TextField
          label="Süre (dakika)"
          accessibilityLabel="Süre (dakika)"
          value={durationText}
          onChangeText={setDurationText}
          keyboardType="number-pad"
        />
        <TextField
          label="Başlangıç (UTC)"
          accessibilityLabel="Başlangıç (UTC)"
          value={startsAtUtc}
          onChangeText={setStartsAtUtc}
          autoCapitalize="none"
        />

        <Segment options={STATUS_OPTIONS} value={status} onChange={setStatus} />

        {displayError ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.errorBox,
              {
                backgroundColor: colors.dangerSubtle,
                borderColor: colors.danger,
                borderRadius: RADIUS.md,
              },
            ]}
          >
            <Text variant="caption" tone="danger">
              {displayError}
            </Text>
          </View>
        ) : null}

        <Button
          label="Planı Kaydet"
          variant="primary"
          size="lg"
          fullWidth
          loading={saving}
          disabled={saving}
          onPress={() => void handleSave()}
        />

        {initialPlan && onDelete ? (
          <Button
            label="Planı Sil"
            variant="danger"
            size="md"
            fullWidth
            disabled={saving}
            onPress={() => void onDelete(initialPlan)}
          />
        ) : null}
      </View>
    </SafeKeyboardContainer>
  );
}

export function StudyPlanSheet({
  visible,
  initialPlan,
  timezone,
  saving = false,
  conflictOrError,
  onSave,
  onDelete,
  onClose,
}: StudyPlanSheetProps) {
  return (
    <BottomSheet
      visible={visible}
      title={initialPlan ? 'Planı Düzenle' : 'Yeni Çalışma Planı'}
      onClose={onClose}
      testID="study-plan-sheet"
    >
      {visible ? (
        <StudyPlanForm
          key={initialPlan?.id ?? 'new'}
          initialPlan={initialPlan}
          timezone={timezone}
          saving={saving}
          conflictOrError={conflictOrError}
          onSave={onSave}
          onDelete={onDelete}
        />
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: SPACING.md,
  },
  errorBox: {
    borderWidth: 1,
    padding: SPACING.md,
  },
});
