import React, { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useTheme } from '@/providers/ThemeProvider';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { Button, Card, Header, Icon, Screen, Text } from '@/design-system/primitives';
import {
  getPermissionSnapshot,
  openAppSettings,
  requestAppPermission,
  type AppPermission,
  type PermissionSnapshot,
  type PermissionState,
} from '@/services/device/permissions';

const PERMISSIONS: readonly { key: AppPermission; title: string; description: string }[] = [
  {
    key: 'notifications',
    title: 'Bildirimler',
    description: 'Duyurular, kurs güncellemeleri ve öğrenme hatırlatmaları.',
  },
  {
    key: 'photos',
    title: 'Fotoğraf erişimi',
    description: 'Profil fotoğrafı seçerken yalnız seçtiğiniz görsel kullanılır.',
  },
  {
    key: 'biometrics',
    title: 'Biyometrik doğrulama',
    description: 'İsteğe bağlı uygulama kilidi için cihaz doğrulaması.',
  },
];

const STATUS_LABELS: Record<PermissionState, string> = {
  UNKNOWN: 'Durum okunamadı',
  NOT_DETERMINED: 'Henüz sorulmadı',
  GRANTED: 'İzin verildi',
  DENIED: 'İzin verilmedi',
  BLOCKED: 'Sistem ayarlarından açılmalı',
  RESTRICTED: 'Kısıtlandı',
  NOT_SUPPORTED: 'Bu cihazda desteklenmiyor',
  PARTIALLY_GRANTED: 'Kısmen izin verildi',
};

export function PermissionsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [snapshots, setSnapshots] = useState<Record<string, PermissionSnapshot>>({});
  const [busy, setBusy] = useState<AppPermission | null>(null);

  const refresh = useCallback(async () => {
    const entries = await Promise.all(
      PERMISSIONS.map(async (permission) => [permission.key, await getPermissionSnapshot(permission.key)] as const),
    );
    setSnapshots(Object.fromEntries(entries));
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => {
      void refresh();
    }, 0);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      clearTimeout(initial);
      subscription.remove();
    };
  }, [refresh]);

  const handleRequest = async (key: AppPermission) => {
    setBusy(key);
    try {
      const next = await requestAppPermission(key);
      setSnapshots((current) => ({ ...current, [key]: next }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="permissions-screen">
      <Header title="İzinler ve Cihaz" showBack onBack={() => safeBack(router, '/settings')} />
      <Text variant="body" tone="secondary">
        İzinler yalnız ilgili özellik kullanıldığında istenir. Uygulamanın temel eğitim özellikleri izin verilmeden de çalışır.
      </Text>

      {PERMISSIONS.map((permission) => {
        const snapshot = snapshots[permission.key];
        const state = snapshot?.state ?? 'UNKNOWN';
        const canAsk = state === 'NOT_DETERMINED' || state === 'DENIED';
        const blocked = state === 'BLOCKED';
        return (
          <Card key={permission.key} style={styles.card}>
            <View style={styles.row}>
              <View style={[styles.iconBadge, { backgroundColor: colors.surfaceMuted }]}>
                <Icon
                  name={
                    permission.key === 'notifications'
                      ? 'notifications-outline'
                      : permission.key === 'photos'
                        ? 'images-outline'
                        : 'finger-print-outline'
                  }
                  size={20}
                  tone="secondary"
                />
              </View>
              <View style={styles.flex1}>
                <Text variant="label">{permission.title}</Text>
                <Text variant="caption" tone="secondary">
                  {permission.description}
                </Text>
              </View>
            </View>
            <View style={styles.statusRow}>
              <View
                style={[
                  styles.statusPill,
                  {
                    backgroundColor:
                      state === 'GRANTED' ? colors.successSubtle : colors.surfaceMuted,
                    borderColor: colors.border.subtle,
                  },
                ]}
              >
                <Text variant="caption" tone={state === 'GRANTED' ? 'primary' : 'secondary'}>
                  {STATUS_LABELS[state]}
                </Text>
              </View>
              {busy === permission.key ? (
                <Button label="Denetleniyor" variant="ghost" size="sm" loading disabled />
              ) : canAsk ? (
                <Button
                  label="İzin ver"
                  variant="secondary"
                  size="sm"
                  accessibilityLabel={`${permission.title} için izin ver`}
                  disabled={busy !== null}
                  onPress={() => void handleRequest(permission.key)}
                  testID={`permission-request-${permission.key}`}
                />
              ) : blocked ? (
                <Button
                  label="Ayarları aç"
                  variant="secondary"
                  size="sm"
                  accessibilityLabel={`${permission.title} için ayarları aç`}
                  disabled={busy !== null}
                  onPress={() => void openAppSettings()}
                  testID={`permission-settings-${permission.key}`}
                />
              ) : null}
            </View>
          </Card>
        );
      })}

      <Button label="Durumu yenile" variant="ghost" size="md" fullWidth onPress={() => void refresh()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: { flex: 1, gap: 2 },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  statusPill: {
    borderRadius: RADIUS.pill,
    borderWidth: BORDER_WIDTH.thin,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
});
