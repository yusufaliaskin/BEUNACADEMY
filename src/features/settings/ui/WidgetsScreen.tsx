import React, { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Button, Card, Header, Icon, Screen, Text } from '@/design-system/primitives';
import {
  requestWidgetPin,
  widgetsAvailable,
  type WidgetKind,
} from '@/services/device/widgetSync';

const WIDGETS: readonly { kind: WidgetKind; title: string; description: string }[] = [
  {
    kind: 'continue',
    title: 'Öğrenmeye Devam Et',
    description: 'Son kursunuz, son dersiniz ve gerçek ilerleme yüzdeniz.',
  },
  {
    kind: 'stats',
    title: 'Öğrenme İstatistikleri',
    description: 'Devam eden kurs sayısı ve tamamlanan ders sayısı.',
  },
  {
    kind: 'daily',
    title: 'Günlük Öğrenme',
    description: 'Günlük hedefiniz ve bugünkü gerçek ilerlemeniz.',
  },
  {
    kind: 'quick',
    title: 'Hızlı Erişim',
    description: 'Keşfet, öğrenimlerim, devam et ve yer imleri kısayolları.',
  },
];

export function WidgetsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [message, setMessage] = useState<string | null>(null);
  const supported = Platform.OS === 'android' && widgetsAvailable();

  const handleAdd = (kind: WidgetKind) => {
    const requested = requestWidgetPin(kind);
    setMessage(
      requested
        ? 'Onay penceresinden ana ekrana ekleyin.'
        : 'Bu launcher widget sabitlemeyi desteklemiyor. Widget listesinden manuel ekleyin.',
    );
  };

  return (
    <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="widgets-screen">
      <Header title="Ana Ekran Widget'ları" showBack onBack={() => safeBack(router, '/settings')} />
      <Text variant="body" tone="secondary">
        {"Widget'lar gerçek hesap verilerinizi gösterir ve uygulamaya güvenli bağlantıyla açılır."}
      </Text>
      {!supported ? (
        <Text variant="bodySmall" tone="secondary">
          {"Bu cihaz uygulama içinden widget eklemeyi desteklemiyor. Widget'lar Android ana ekranında kullanılabilir."}
        </Text>
      ) : null}

      {WIDGETS.map((widget) => (
        <Card key={widget.kind} style={styles.card}>
          <View style={styles.row}>
            <View style={[styles.iconBadge, { backgroundColor: colors.surfaceMuted }]}>
              <Icon name="grid-outline" size={20} tone="secondary" />
            </View>
            <View style={styles.flex1}>
              <Text variant="label">{widget.title}</Text>
              <Text variant="caption" tone="secondary">
                {widget.description}
              </Text>
            </View>
          </View>
          <Button
            label="Ana ekrana ekle"
            variant="secondary"
            size="sm"
            fullWidth
            disabled={!supported}
            onPress={() => handleAdd(widget.kind)}
            testID={`widget-add-${widget.kind}`}
          />
        </Card>
      ))}

      {message ? (
        <Text variant="bodySmall" tone="secondary" accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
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
});
