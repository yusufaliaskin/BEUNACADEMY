import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Modal, StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { SPACING, RADIUS } from '@/design-system/tokens';
import { Button, Card, Text } from '@/design-system/primitives';
import { authenticateWithBiometrics, hasBiometrics } from '@/services/device/deviceCapabilities';
import { readAppLockSettings, subscribeAppLockSettings, writeAppLockSettings, type AppLockSettings } from '@/services/device/appLockStorage';

export function AppLockProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const [settings, setSettings] = useState<AppLockSettings | null>(null);
  const [locked, setLocked] = useState(false);
  const settingsRef = useRef<AppLockSettings | null>(null);

  useEffect(() => {
    let active = true;
    void readAppLockSettings().then((value) => {
      if (!active) return;
      settingsRef.current = value;
      setSettings(value);
      if (value.enabled && hasBiometrics()) setLocked(true);
    });
    const unsubscribe = subscribeAppLockSettings((value) => {
      if (!active) return;
      settingsRef.current = value;
      setSettings(value);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const current = settingsRef.current;
      if (!current?.enabled || !hasBiometrics()) return;
      if (state === 'background' || state === 'inactive') {
        const next = { ...current, lastActiveAt: Date.now() };
        settingsRef.current = next;
        void writeAppLockSettings({ lastActiveAt: next.lastActiveAt });
        return;
      }
      if (state === 'active') {
        const last = current.lastActiveAt ?? 0;
        if (Date.now() - last >= current.timeoutSeconds * 1000) setLocked(true);
      }
    });
    return () => subscription.remove();
  }, []);

  const unlock = useCallback(async () => {
    const ok = await authenticateWithBiometrics('BEÜN Academy kilidini aç');
    if (!ok) return;
    setLocked(false);
    const next = { ...(settingsRef.current ?? { enabled: true, timeoutSeconds: 60, lastActiveAt: null }), lastActiveAt: Date.now() };
    settingsRef.current = next;
    void writeAppLockSettings({ lastActiveAt: next.lastActiveAt });
  }, []);

  return (
    <>
      {children}
      {settings?.enabled && locked ? (
        <Modal visible transparent animationType="fade">
          <View style={styles.backdrop}>
            <Card style={styles.card} testID="app-lock-overlay">
              <Text variant="sectionTitle" align="center">Uygulama Kilitli</Text>
              <Text variant="body" tone="secondary" align="center">
                Devam etmek için cihaz doğrulaması gerekir.
              </Text>
              <Button label="Kilidi Aç" variant="primary" size="lg" fullWidth onPress={() => void unlock()} />
              <Text variant="caption" tone="muted" align="center" style={{ color: colors.text.muted }}>
                Biyometrik doğrulama başarısız olursa cihaz parolası kullanılabilir.
              </Text>
            </Card>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4,10,22,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
  },
  card: {
    gap: SPACING.md,
    borderRadius: RADIUS.card,
    width: '100%',
    maxWidth: 360,
  },
});
