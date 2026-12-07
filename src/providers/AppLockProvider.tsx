import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useMotionConfig } from '@/design-system/motion';
import { BORDER_WIDTH, RADIUS, SPACING, getElevationStyle } from '@/design-system/tokens';
import { Button, Icon, Text } from '@/design-system/primitives';
import { authenticateWithBiometrics, hasBiometrics } from '@/services/device/deviceCapabilities';
import { readAppLockSettings, subscribeAppLockSettings, writeAppLockSettings, type AppLockSettings } from '@/services/device/appLockStorage';

export function AppLockProvider({ children }: { children: React.ReactNode }) {
  const { colors, resolvedMode } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const { dialogMaxWidth, height, isShortLandscape } = useWindowSizeClass();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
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

  const maxDialogHeight = Math.max(
    240,
    height - Math.max(insets.top + insets.bottom, SPACING.xxxl * 2),
  );

  return (
    <>
      {children}
      {settings?.enabled && locked ? (
        <Modal visible transparent animationType={reduceMotion ? 'none' : 'fade'}>
          <View
            style={[
              styles.backdrop,
              {
                backgroundColor: colors.scrim,
                paddingTop: Math.max(insets.top, isShortLandscape ? SPACING.md : SPACING.xl),
                paddingBottom: Math.max(insets.bottom, isShortLandscape ? SPACING.md : SPACING.xl),
                paddingHorizontal: isShortLandscape ? SPACING.md : SPACING.xl,
              },
            ]}
          >
            <View
              accessibilityViewIsModal
              testID="app-lock-overlay"
              style={[
                styles.dialog,
                getElevationStyle('elevated', resolvedMode),
                {
                  maxWidth: dialogMaxWidth,
                  maxHeight: maxDialogHeight,
                  backgroundColor: colors.surfaceElevated,
                  borderColor: colors.border.subtle,
                  borderRadius: RADIUS.dialog,
                },
              ]}
            >
              <ScrollView bounces={false} contentContainerStyle={styles.card}>
                <View style={[styles.iconBadge, { backgroundColor: colors.brand.soft }]}>
                  <Icon name="lock-closed-outline" size={24} color={colors.brand.primary} />
                </View>
                <Text variant="sectionTitle" align="center">Uygulama Kilitli</Text>
                <Text variant="body" tone="secondary" align="center">
                  Devam etmek için cihaz doğrulaması gerekir.
                </Text>
                <Button label="Kilidi Aç" variant="primary" size="lg" fullWidth onPress={() => void unlock()} />
                <Text variant="caption" tone="muted" align="center">
                  Biyometrik doğrulama başarısız olursa cihaz parolası kullanılabilir.
                </Text>
              </ScrollView>
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialog: {
    width: '100%',
    borderWidth: BORDER_WIDTH.thin,
    padding: SPACING.xl,
  },
  card: {
    gap: SPACING.md,
  },
  iconBadge: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.pill,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
