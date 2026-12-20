import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useTheme } from '@/providers/ThemeProvider';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { Button, Card, Header, Icon, Screen, Segment, Switch, Text } from '@/design-system/primitives';
import { authenticateWithBiometrics, hasBiometrics } from '@/services/device/deviceCapabilities';
import { readAppLockSettings, writeAppLockSettings } from '@/services/device/appLockStorage';

const TIMEOUTS = [
  { value: '30', label: '30 sn' },
  { value: '60', label: '1 dk' },
  { value: '120', label: '2 dk' },
  { value: '300', label: '5 dk' },
];

export function AppLockScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [enabled, setEnabled] = useState(false);
  const [timeoutSeconds, setTimeoutSeconds] = useState(60);
  const [capability] = useState(() => hasBiometrics());
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void readAppLockSettings().then((settings) => {
      setEnabled(settings.enabled);
      setTimeoutSeconds(settings.timeoutSeconds);
    });
  }, []);

  const update = (next: { enabled?: boolean; timeoutSeconds?: number }) => {
    if (next.enabled !== undefined) setEnabled(next.enabled);
    if (next.timeoutSeconds !== undefined) setTimeoutSeconds(next.timeoutSeconds);
    void writeAppLockSettings(next);
  };

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="app-lock-screen">
      <Header title="Uygulama Kilidi" showBack onBack={() => safeBack(router, '/settings/security')} />
      <Card style={styles.card}>
        <Switch
          label="Biyometrik uygulama kilidi"
          description="Uygulamaya dönüşte cihaz doğrulaması istenir"
          value={enabled}
          onValueChange={(value) => {
            if (!capability) {
              setMessage('Bu build cihaz doğrulama modülünü içermiyor; native build sonrası etkinleştirilebilir.');
              return;
            }
            update({ enabled: value });
          }}
          disabled={!capability}
        />
        <Text variant="label" tone="secondary">Otomatik kilit süresi</Text>
        <Segment
          options={TIMEOUTS}
          value={String(timeoutSeconds)}
          onChange={(value) => update({ timeoutSeconds: Number(value) })}
        />
        {capability ? (
          <Button
            label="Cihaz Doğrulamasını Test Et"
            variant="secondary"
            size="md"
            fullWidth
            onPress={() => void authenticateWithBiometrics('BEUN Academy doğrulama testi').then((ok) => setMessage(ok ? 'Doğrulama başarılı.' : 'Doğrulama tamamlanmadı.'))}
          />
        ) : (
          <View style={[styles.infoBox, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
            <Icon name="information-circle-outline" size={18} tone="secondary" />
            <Text variant="caption" tone="secondary" style={styles.flex1}>
              Bu özellik mevcut uygulama sürümünde kullanılamıyor. Cihaz doğrulaması bu sürümde desteklenmiyor.
              Biyometrik kilidi kullanmak için cihaz doğrulamasını destekleyen bir uygulama sürümü gerekir.
            </Text>
          </View>
        )}
        {message ? <Text variant="bodySmall" tone="secondary" accessibilityLiveRegion="polite">{message}</Text> : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.thin,
  },
  flex1: { flex: 1 },
});
