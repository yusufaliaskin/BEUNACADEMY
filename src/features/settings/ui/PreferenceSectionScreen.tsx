import React, { useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import type { ThemePreference, UserId } from '@/contracts/models';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { usePreferences, useUpdatePreferences } from '@/features/profile/hooks/useProfile';
import { hasHaptics } from '@/services/device/deviceCapabilities';
import { hasLocalNotifications, syncReminderSchedule } from '@/services/device/reminderScheduler';
import { useReadingLineHeight, useReadingScale } from '@/features/learning/hooks/useReadingScale';
import { ReadingScaleControl } from '@/features/learning/ui/ReadingScaleControl';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { persistThemePreference } from '@/providers/themePreferenceStorage';
import { SPACING } from '@/design-system/tokens';
import { Card, Divider, ErrorState, Header, ListRow, Screen, Segment, Skeleton, Switch, Text } from '@/design-system/primitives';
import { SettingsIconBadge } from './SettingsIconBadge';

export type PreferenceSection = 'appearance' | 'accessibility' | 'notifications' | 'learning';

const SECTION_META: Record<PreferenceSection, { title: string; description: string }> = {
  appearance: { title: 'Görünüm', description: 'Tema, yüzeyler ve Liquid Glass davranışı' },
  accessibility: { title: 'Erişilebilirlik', description: 'Kontrast, hareket ve okuma ölçeği' },
  notifications: { title: 'Bildirimler', description: 'Uygulama içi bildirim ve hatırlatıcı tercihleri' },
  learning: { title: 'Öğrenim Tercihleri', description: 'Hedefler, okuma ve video davranışı' },
};

export function PreferenceSectionScreen({
  section,
  profileRepo,
  accountId: accountIdProp,
}: {
  readonly section: PreferenceSection;
  readonly profileRepo?: SupabaseProfileRepository;
  readonly accountId?: UserId | null;
}) {
  const router = useRouter();
  const { session } = useAuthGate();
  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => profileRepo ?? appServices?.profile ?? new SupabaseProfileRepository(),
    [profileRepo, appServices],
  );
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);
  const preferencesQuery = usePreferences(repo, accountId);
  const updatePreferences = useUpdatePreferences(repo, accountId);
  const {
    themePreference, highContrast, userReduceMotion,
    setThemePreference, setHighContrast, setReduceMotion, setReduceTransparency,
    setLiquidGlassMode, setFontScale,
  } = useTheme();
  const { scale: readingScale, setScale: setReadingScale } = useReadingScale(accountId);
  const { lineHeightScale: readingLineHeight, setLineHeightScale: setReadingLineHeight } = useReadingLineHeight(accountId);
  const [message, setMessage] = useState<string | null>(null);
  const prefs = preferencesQuery.data;
  const hapticsAvailable = hasHaptics();
  const remindersAvailable = hasLocalNotifications();
  const busy = !prefs || updatePreferences.isPending;
  const meta = SECTION_META[section];

  const persist = (input: Parameters<typeof updatePreferences.mutate>[0]) => {
    setMessage(null);
    updatePreferences.mutate(input, {
      onError: (error) => setMessage(error.safeMessage || 'Tercih kaydedilemedi.'),
    });
  };

  const changeTheme = (next: ThemePreference) => {
    setThemePreference(next);
    void persistThemePreference(next);
    persist({ themePreference: next });
  };

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID={`settings-${section}-screen`}>
      <Header title={meta.title} subtitle={meta.description} showBack onBack={() => safeBack(router, '/settings')} />
      {preferencesQuery.isError ? (
        <ErrorState
          message={preferencesQuery.error.safeMessage}
          onRetry={() => void preferencesQuery.refetch()}
        />
      ) : !prefs ? (
        <Card style={styles.card} testID={`settings-${section}-loading`}>
          <Skeleton height={48} />
          <Skeleton height={48} />
          <Skeleton height={48} />
        </Card>
      ) : prefs ? (
        <>
          {section === 'appearance' ? (
            <Card style={styles.card}>
              <Text variant="label" tone="secondary">Uygulama teması</Text>
              <Text variant="bodySmall" tone="secondary">Sistem seçeneği cihazınızın görünümünü izler.</Text>
              <Segment
                options={[{ value: 'system', label: 'Sistem' }, { value: 'light', label: 'Açık' }, { value: 'dark', label: 'Koyu' }]}
                value={prefs.themePreference ?? themePreference}
                onChange={(next) => changeTheme(next as ThemePreference)}
                testID="settings-appearance-theme"
              />
              <Text variant="label" tone="secondary">Liquid Glass</Text>
              <Segment
                options={[{ value: 'full', label: 'Tam' }, { value: 'reduced', label: 'Azaltılmış' }, { value: 'flat', label: 'Sade' }]}
                value={prefs.liquidGlassMode ?? 'full'}
                onChange={(next) => {
                  const mode = next as 'full' | 'reduced' | 'flat';
                  setLiquidGlassMode(mode);
                  persist({ liquidGlassMode: mode });
                }}
                testID="settings-liquid-glass"
              />
              <Switch
                label="Azaltılmış saydamlık"
                description="Glass yüzeylerde opak fallback kullanılır"
                value={prefs.reduceTransparency}
                onValueChange={(next) => { setReduceTransparency(next); persist({ reduceTransparency: next }); }}
              />
              <Switch
                label="Titreşim"
                description={hapticsAvailable ? 'Buton etkileşimlerinde hafif titreşim' : 'Bu özellik mevcut uygulama sürümünde kullanılamıyor; kayıtlı tercihiniz korunuyor.'}
                value={hapticsAvailable ? prefs.hapticsEnabled : false}
                onValueChange={(next) => persist({ hapticsEnabled: next })}
                disabled={!hapticsAvailable || busy}
              />
            </Card>
          ) : null}

          {section === 'accessibility' ? (
            <Card style={styles.card}>
              <Switch
                label="Yüksek Kontrast"
                description="Metin ve kenarlık kontrastını artırır"
                value={prefs.highContrast ?? highContrast}
                onValueChange={(next) => { setHighContrast(next); persist({ highContrast: next }); }}
              />
              <Switch
                label="Hareketi Azalt"
                description="Geçiş animasyonlarını sadeleştirir"
                value={prefs.reduceMotion ?? userReduceMotion}
                onValueChange={(next) => { setReduceMotion(next); persist({ reduceMotion: next }); }}
                disabled={busy}
              />
              <Text variant="label" tone="secondary">Yazı boyutu</Text>
              <Text variant="bodySmall" tone="secondary">Uygulama genelindeki metin boyutunu ayarlayın.</Text>
              <Segment
                options={[{ value: '0.9', label: 'Küçük' }, { value: '1', label: 'Normal' }, { value: '1.1', label: 'Büyük' }, { value: '1.2', label: 'Çok Büyük' }]}
                value={String(prefs.fontScale ?? 1)}
                onChange={(next) => { setFontScale(Number(next)); persist({ fontScale: Number(next) }); }}
                testID="settings-font-scale"
              />
              <ReadingScaleControl
                scale={readingScale}
                onChange={setReadingScale}
                lineHeightScale={readingLineHeight}
                onLineHeightChange={setReadingLineHeight}
                label="Ders okuma boyutu"
                testID="settings-reading-size"
              />
            </Card>
          ) : null}

          {section === 'notifications' ? (
            <Card style={styles.card}>
              <Switch
                label="Yeni Kurslar"
                description="Yayınlanan yeni kurslar için uygulama içi bildirim"
                value={prefs.notifyNewCourses ?? true}
                onValueChange={(next) => persist({ notifyNewCourses: next })}
                disabled={busy}
              />
              <Switch
                label="Güvenlik Bildirimleri"
                description="Güvenlik bildirimleri kapatılamaz"
                value
                onValueChange={() => undefined}
                disabled
              />
              <Switch
                label="Kurs Güncellemeleri"
                value={prefs.notifyCourseUpdates}
                onValueChange={(next) => persist({ notifyCourseUpdates: next })}
                disabled={busy}
              />
              <Switch
                label="Duyurular"
                value={prefs.notifyAnnouncements ?? true}
                onValueChange={(next) => persist({ notifyAnnouncements: next })}
                disabled={busy}
              />
              <Switch
                label="Ders Hatırlatmaları"
                description={remindersAvailable ? 'Yerel hatırlatıcı planlanır' : 'Yerel hatırlatıcı bu sürümde kullanılamıyor; kayıtlı tercihiniz korunuyor.'}
                value={remindersAvailable ? prefs.remindersEnabled : false}
                onValueChange={(next) => {
                  persist({ remindersEnabled: next });
                  if (accountId && remindersAvailable) {
                    void syncReminderSchedule({
                      accountId,
                      enabled: next,
                      time: prefs.reminderTime ?? '20:00',
                      days: prefs.reminderDays.split(',').map(Number).filter((day) => Number.isInteger(day) && day >= 1 && day <= 7),
                    });
                  }
                }}
                disabled={busy || !remindersAvailable}
              />
              <Divider />
              <ListRow
                title="Hatırlatıcı günleri ve saati"
                subtitle="Ayrıntılı planlama"
                leading={<SettingsIconBadge name="alarm-outline" />}
                onPress={() => router.push('/settings/reminders' as never)}
              />
            </Card>
          ) : null}

          {section === 'learning' ? (
            <>
              <Card style={styles.card}>
                <Text variant="label" tone="secondary">Günlük hedef</Text>
                <Segment
                  options={[{ value: '15', label: '15 dk' }, { value: '30', label: '30 dk' }, { value: '45', label: '45 dk' }, { value: '60', label: '60 dk' }]}
                  value={String(prefs.dailyGoalMinutes)}
                  onChange={(next) => persist({ dailyGoalMinutes: Number(next) })}
                />
                <Text variant="label" tone="secondary">Haftalık hedef</Text>
                <Segment
                  options={[{ value: '0', label: 'Kapalı' }, { value: '60', label: '1 sa' }, { value: '120', label: '2 sa' }, { value: '180', label: '3 sa' }, { value: '300', label: '5 sa' }]}
                  value={String(prefs.weeklyGoalMinutes)}
                  onChange={(next) => persist({ weeklyGoalMinutes: Number(next) })}
                />
                <Switch
                  label="Otomatik sonraki ders"
                  description="Tamamlanan yazılı dersten sonra sıradaki ders açılır"
                  value={prefs.autoNextLesson}
                  onValueChange={(next) => persist({ autoNextLesson: next })}
                  disabled={busy}
                />
              </Card>
              <Card style={styles.card}>
                <Text variant="label" tone="secondary">Ders okuma teması</Text>
                <Segment
                  options={[{ value: 'system', label: 'Sistem' }, { value: 'light', label: 'Açık' }, { value: 'dark', label: 'Koyu' }, { value: 'sepia', label: 'Sepya' }]}
                  value={prefs.readingTheme}
                  onChange={(next) => persist({ readingTheme: next as 'system' | 'light' | 'dark' | 'sepia' })}
                />
                <Text variant="label" tone="secondary">Varsayılan video hızı</Text>
                <Segment
                  options={[{ value: '0.75', label: '0.75x' }, { value: '1', label: '1x' }, { value: '1.25', label: '1.25x' }, { value: '1.5', label: '1.5x' }]}
                  value={String(prefs.defaultVideoSpeed)}
                  onChange={(next) => persist({ defaultVideoSpeed: Number(next) })}
                />
              </Card>
              <Card style={styles.listCard}>
                <ListRow
                  title="Öğrenim takvimi"
                  subtitle="Aylık plan ve tamamlanan dersler"
                  leading={<SettingsIconBadge name="calendar-outline" />}
                  onPress={() => router.push('/settings/calendar' as never)}
                />
                <Divider />
                <ListRow
                  title="Çalışma planı"
                  subtitle="Haftalık gün bazlı hedefler"
                  leading={<SettingsIconBadge name="flag-outline" />}
                  onPress={() => router.push('/settings/study-plan' as never)}
                />
                <Divider />
                <ListRow
                  title="Öğrenim geçmişi"
                  subtitle="Son konumlar ve etkinlikler"
                  leading={<SettingsIconBadge name="time-outline" />}
                  onPress={() => router.push('/settings/history' as never)}
                />
                <Divider />
                <ListRow
                  title="Öğrenim istatistikleri"
                  subtitle="Gerçek ilerleme özeti"
                  leading={<SettingsIconBadge name="stats-chart-outline" />}
                  onPress={() => router.push('/settings/stats' as never)}
                />
                <Divider />
                <ListRow
                  title="Kaydedilen dersler"
                  subtitle="Ders okuyucuda kaydedilenler"
                  leading={<SettingsIconBadge name="bookmark-outline" />}
                  onPress={() => router.push('/settings/saved-lessons' as never)}
                />
              </Card>
            </>
          ) : null}
          {message ? <Text variant="bodySmall" tone="danger" accessibilityRole="alert">{message}</Text> : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  listCard: { paddingVertical: SPACING.xs, gap: 0 },
});
