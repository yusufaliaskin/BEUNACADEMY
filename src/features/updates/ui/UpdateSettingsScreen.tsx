import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Application from 'expo-application';
import { safeBack } from '@/design-system/navigation/safeBack';
import { SPACING } from '@/design-system/tokens';
import { Badge, Button, Card, Divider, Header, Screen, Text } from '@/design-system/primitives';
import { useOptionalAppUpdate } from '../providers/UpdateProvider';
import { isInAppApkUpdateSupported } from '@/config/distribution';

const PHASE_LABELS: Record<string, string> = {
  IDLE: 'Henüz kontrol edilmedi',
  CHECKING: 'Kontrol ediliyor…',
  UP_TO_DATE: 'Uygulamanız güncel',
  UPDATE_AVAILABLE: 'Yeni sürüm mevcut',
  DEFERRED: 'Güncelleme ertelendi',
  DOWNLOADING: 'İndiriliyor…',
  VERIFYING: 'Doğrulanıyor…',
  READY_TO_INSTALL: 'Kuruluma hazır',
  INSTALL_PERMISSION_REQUIRED: 'Kurulum izni gerekli',
  INSTALLING: 'Kurulum açılıyor…',
  CANCELLED: 'İndirme iptal edildi',
  ERROR: 'Kontrol başarısız',
};

function formatCheckedAt(value: number | null): string {
  if (!value) return 'Hiç kontrol edilmedi';
  const date = new Date(value);
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function UpdateSettingsScreen() {
  const router = useRouter();
  const update = useOptionalAppUpdate();
  if (!isInAppApkUpdateSupported()) {
    return (
      <Screen contentStyle={styles.container} testID="update-settings-store-managed">
        <Header title="Yazılım Güncelleme" showBack onBack={() => safeBack(router, '/settings')} />
        <Card style={styles.card}>
          <Text variant="body" tone="secondary">
            Güncellemeler Google Play üzerinden yönetilir. Bu ekranda APK indirme veya kurulum yapılmaz.
          </Text>
        </Card>
      </Screen>
    );
  }
  if (!update) {
    return (
      <Screen contentStyle={styles.container}>
        <Header title="Yazılım Güncelleme" showBack onBack={() => safeBack(router, '/settings')} />
        <Card style={styles.card}><Text variant="body" tone="secondary">Güncelleme servisi bu ortamda kullanılamıyor.</Text></Card>
      </Screen>
    );
  }

  return (
    <Screen scroll contentStyle={styles.container} testID="update-settings-screen">
      <Header title="Yazılım Güncelleme" showBack onBack={() => safeBack(router, '/settings')} />

      <Card style={styles.card}>
        <View style={styles.row}>
          <Text variant="body">Mevcut sürüm</Text>
          <Text variant="label" tabular>
            {Platform.OS === 'web'
              ? update.currentVersionName
              : `${update.currentVersionName} (${update.currentVersionCode})`}
          </Text>
        </View>
        <Divider />
        <View style={styles.row}>
          <Text variant="body">Paket</Text>
          <Text variant="caption" tone="secondary" style={styles.rowValue} numberOfLines={1}>
            {Application.applicationId ?? '—'}
          </Text>
        </View>
        <Divider />
        <View style={styles.row}>
          <Text variant="body">Son kontrol</Text>
          <Text variant="caption" tone="secondary" tabular>{formatCheckedAt(update.lastCheckedAt)}</Text>
        </View>
        <Divider />
        <View style={styles.row}>
          <Text variant="body">Durum</Text>
          <Badge
            label={PHASE_LABELS[update.phase] ?? update.phase}
            tone={update.phase === 'ERROR' ? 'danger' : update.phase === 'UP_TO_DATE' ? 'success' : 'neutral'}
          />
        </View>
        {update.error ? <Text variant="caption" tone="danger" accessibilityRole="alert">{update.error}</Text> : null}
      </Card>

      {update.candidate ? (
        <Card style={styles.card}>
          <Text variant="cardTitle">Yeni sürüm: {update.candidate.manifest.versionName}</Text>
          <Text variant="caption" tone="secondary">
            {(update.candidate.manifest.sizeBytes / (1024 * 1024)).toFixed(1)} MB · {update.candidate.manifest.supportedAbis.join(', ')}
          </Text>
          {update.candidate.manifest.releaseNotes.map((note, index) => (
            <Text key={`${index}-${note.slice(0, 10)}`} variant="body" tone="secondary">• {note}</Text>
          ))}
          <Button
            label="Güncelleme Ayrıntıları"
            variant="primary"
            size="lg"
            fullWidth
            onPress={update.openModal}
          />
        </Card>
      ) : null}

      <Button
        label="Güncellemeleri Kontrol Et"
        variant="secondary"
        size="lg"
        fullWidth
        loading={update.phase === 'CHECKING'}
        onPress={() => void update.checkForUpdates(true)}
      />
      <Text variant="caption" tone="muted">
        Güncellemeler GitHub Releases üzerinden dağıtılır. Kurulum, Android sistem onayıyla gerçekleşir.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.md, paddingVertical: SPACING.xs },
  rowValue: { flexShrink: 1, textAlign: 'right' },
});
