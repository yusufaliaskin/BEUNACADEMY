import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import type { UserId } from '@/contracts/models';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { usePreferences, useUpdatePreferences } from '@/features/profile/hooks/useProfile';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { Button, Card, Chip, ErrorState, Header, Icon, SafeKeyboardContainer, Screen, Skeleton, Switch, Text, TextField } from '@/design-system/primitives';
import { hasLocalNotifications, syncReminderSchedule, type ReminderScheduleStatus } from '@/services/device/reminderScheduler';

const DAYS = [
  { value: 1, label: 'Pazartesi' }, { value: 2, label: 'Salı' }, { value: 3, label: 'Çarşamba' },
  { value: 4, label: 'Perşembe' }, { value: 5, label: 'Cuma' }, { value: 6, label: 'Cumartesi' }, { value: 7, label: 'Pazar' },
];

export function ReminderScreen({ accountId }: { accountId?: UserId | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { session } = useAuthGate();
  const userId = accountId !== undefined ? accountId : (session?.user.id ?? null);
  const appServices = useOptionalAppServices();
  const repo = useMemo(() => appServices?.profile ?? new SupabaseProfileRepository(), [appServices]);
  const preferences = usePreferences(repo, userId);
  const update = useUpdatePreferences(repo, userId);
  const [enabledOverride, setEnabledOverride] = useState<boolean | null>(null);
  const [timeOverride, setTimeOverride] = useState<string | null>(null);
  const [daysOverride, setDaysOverride] = useState<number[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [scheduleStatus, setScheduleStatus] = useState<ReminderScheduleStatus | null>(null);
  const notificationsAvailable = hasLocalNotifications();

  const savedDays = preferences.data?.reminderDays
    ? preferences.data.reminderDays.split(',').map((value) => Number(value)).filter((value) => value >= 1 && value <= 7)
    : [];
  const enabled = enabledOverride ?? preferences.data?.remindersEnabled ?? false;
  const time = timeOverride ?? preferences.data?.reminderTime ?? '20:00';
  const days = daysOverride ?? savedDays;

  const toggleDay = (day: number) => {
    setMessage(null);
    setScheduleStatus(null);
    setDaysOverride(days.includes(day) ? days.filter((value) => value !== day) : [...days, day].sort((a, b) => a - b));
  };

  const save = () => {
    setMessage(null);
    setScheduleStatus(null);
    if ((enabled || time.length > 0) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time.trim())) {
      setMessage('Saat SS:DD biçiminde olmalıdır.');
      return;
    }
    if (enabled && days.length === 0) {
      setMessage('En az bir hatırlatma günü seçin.');
      return;
    }
    update.mutate(
      { remindersEnabled: enabled, reminderTime: time.trim() || null, reminderDays: days.join(',') },
      {
        onSuccess: () => {
          setMessage(notificationsAvailable ? 'Hatırlatıcı tercihleri kaydedildi.' : 'Hatırlatıcı tercihi kaydedildi; bu cihazda henüz planlanamıyor.');
          if (!userId || !notificationsAvailable) return;
          void syncReminderSchedule({
            accountId: userId,
            enabled,
            time: time.trim(),
            days,
          }).then(setScheduleStatus);
        },
      },
    );
  };

  return (
    <SafeKeyboardContainer>
      <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="reminders-screen">
        <Header title="Öğrenim Hatırlatıcıları" showBack onBack={() => safeBack(router, '/settings')} />
        {!notificationsAvailable ? (
          <View style={[styles.infoBanner, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
            <Icon name="information-circle-outline" size={18} tone="secondary" />
            <View style={styles.flex1}>
              <Text variant="label">Cihaz desteği sınırlı</Text>
              <Text variant="caption" tone="secondary">
                Tercihiniz hesabınızda kaydedilir; bu cihazda yerel bildirim planlama henüz uygulanamıyor.
              </Text>
            </View>
          </View>
        ) : null}
        {!userId ? <ErrorState message="Hatırlatıcıları yönetmek için oturum açın." /> : preferences.isLoading && !preferences.data ? (
          <Card style={styles.card}><Skeleton height={100} /></Card>
        ) : preferences.isError ? (
          <ErrorState message={preferences.error.safeMessage} onRetry={() => void preferences.refetch()} />
        ) : (
          <Card style={styles.card}>
            <Switch
              label="Hatırlatıcıları etkinleştir"
              description="Seçilen gün ve saatte öğrenim hatırlatması planlanır"
              value={enabled}
              onValueChange={(next) => { setEnabledOverride(next); setMessage(null); setScheduleStatus(null); }}
            />
            <TextField
              label="Saat"
              value={time}
              onChangeText={(next) => { setTimeOverride(next); setMessage(null); setScheduleStatus(null); }}
              placeholder="SS:DD"
              helperText="24 saat biçimini kullanın, örneğin 20:00."
              keyboardType="numbers-and-punctuation"
              maxLength={5}
              reserveMessageSpace
            />
            <Text variant="label" tone="secondary">Günler</Text>
            <View style={styles.days}>
              {DAYS.map((day) => (
                <Chip
                  key={day.value}
                  label={day.label}
                  selected={days.includes(day.value)}
                  onPress={() => toggleDay(day.value)}
                />
              ))}
            </View>
            {update.error ? <Text variant="bodySmall" tone="danger" accessibilityRole="alert">{update.error.safeMessage}</Text> : null}
            {message ? <Text variant="bodySmall" tone={message.includes('kaydedildi') ? 'success' : 'danger'} accessibilityRole={message.includes('kaydedildi') ? undefined : 'alert'}>{message}</Text> : null}
            <Button label="Kaydet" variant="primary" size="lg" fullWidth loading={update.isPending} disabled={update.isPending} onPress={save} />
            <Text variant="caption" tone="muted">
              Tercih hesabınızda saklanır. Cihazda yerel bildirim zamanlaması için native bildirim modülü gerekir.
            </Text>
            {scheduleStatus ? (
              <Text variant="caption" tone={scheduleStatus === 'scheduled' ? 'success' : 'secondary'} testID="reminder-schedule-status">
                {scheduleStatus === 'scheduled'
                  ? 'Bildirimler bu cihazda planlandı.'
                  : scheduleStatus === 'disabled'
                    ? 'Hatırlatıcılar kapalı.'
                    : scheduleStatus === 'denied'
                      ? 'Bildirim izni verilmedi; sistem ayarlarından izin verebilirsiniz.'
                      : scheduleStatus === 'unsupported'
                        ? 'Bu özellik mevcut uygulama sürümünde kullanılamıyor; tercihiniz hesabınızda saklandı.'
                        : 'Bildirim zamanlaması tamamlanamadı; tercih hesabınızda saklandı.'}
              </Text>
            ) : null}
          </Card>
        )}
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.row,
    borderWidth: BORDER_WIDTH.thin,
  },
  flex1: { flex: 1, gap: SPACING.xs },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
});
