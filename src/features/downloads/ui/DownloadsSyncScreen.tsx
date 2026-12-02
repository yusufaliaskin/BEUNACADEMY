import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { CourseId, SyncStatusSnapshot, UserId } from '@/contracts/models';
import { SupabaseDownloadRepository } from '@/features/downloads/data/supabaseDownloadRepository';
import { useDownloadEntitlements } from '@/features/downloads/hooks/useDownloads';
import { TR_STRINGS } from '@/localization';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { SPACING } from '@/design-system/tokens';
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
  Skeleton,
  Text,
} from '@/design-system/primitives';

function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes <= 0) return 'Boyut bilinmiyor';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface DownloadsSyncScreenProps {
  readonly downloadRepo?: SupabaseDownloadRepository;
  readonly accountId?: UserId | null;
  readonly courseId?: CourseId;
  readonly syncSnapshot?: SyncStatusSnapshot | null;
  readonly isOffline?: boolean;
  readonly downloadsEnabled?: boolean;
  readonly onRetrySync?: () => void;
}

export function DownloadsSyncScreen({
  downloadRepo,
  accountId: accountIdProp,
  courseId = '',
  syncSnapshot = null,
  isOffline = false,
  downloadsEnabled = false,
  onRetrySync,
}: DownloadsSyncScreenProps) {
  const router = useRouter();
  const { session } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);

  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => downloadRepo ?? appServices?.downloads ?? new SupabaseDownloadRepository(),
    [downloadRepo, appServices],
  );
  const entitlementsQuery = useDownloadEntitlements(repo, accountId, courseId);
  const assets = entitlementsQuery.data ?? [];

  const pendingCount = syncSnapshot?.pendingCount ?? 0;
  const conflictCount = syncSnapshot?.conflictCount ?? 0;
  const terminalCount = syncSnapshot?.terminalErrorCount ?? 0;

  return (
    <Screen scroll contentStyle={styles.container} testID="downloads-sync-screen">
      <Header title="İndirmeler & Senkronizasyon" showBack onBack={() => router.back()} />

      <OfflineBanner visible={isOffline} />

      <Card style={styles.card}>
        <View style={styles.rowHeader}>
          <Text variant="cardTitle">Senkronizasyon Kuyruğu</Text>
          <Badge
            label={pendingCount > 0 ? TR_STRINGS.common.syncPending : 'Güncel'}
            tone={pendingCount > 0 ? 'warning' : 'success'}
          />
        </View>
        <Text variant="body" tone="secondary">
          {pendingCount > 0
            ? `${pendingCount} bekleyen işlem cihazda saklanıyor.`
            : 'Tüm yerel değişiklikler sunucuyla eşitlendi.'}
        </Text>
        {conflictCount > 0 || terminalCount > 0 ? (
          <Text variant="caption" tone="danger">
            Çakışma: {conflictCount} · Kalıcı hata: {terminalCount}
          </Text>
        ) : null}
        {onRetrySync ? (
          <Button
            label={TR_STRINGS.common.retry}
            variant="secondary"
            size="md"
            onPress={onRetrySync}
          />
        ) : null}
      </Card>

      <Card style={styles.card}>
        <Text variant="cardTitle">Çevrimdışı Materyaller</Text>
        {!downloadsEnabled ? (
          <Text variant="caption" tone="secondary">
            Çevrimdışı medya indirme özelliği bu hesap veya kurs için etkin değil.
          </Text>
        ) : entitlementsQuery.isLoading ? (
          <Skeleton height={24} width="70%" />
        ) : entitlementsQuery.isError ? (
          <ErrorState
            message={entitlementsQuery.error.safeMessage}
            onRetry={() => void entitlementsQuery.refetch()}
          />
        ) : assets.length === 0 ? (
          <EmptyState
            title="İndirilen materyal yok"
            description="Yetkili kurs materyalleri indirildiğinde burada listelenir."
            icon="cloud-download-outline"
          />
        ) : (
          assets.map((asset) => (
            <ListRow
              key={asset.assetId}
              title={`Ders Materyali (${asset.lessonId})`}
              subtitle={`${formatBytes(asset.bytes)} · v${asset.version}`}
              trailing={<Badge label="Cihazda" tone="success" />}
            />
          ))
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.lg,
  },
  card: {
    gap: SPACING.md,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
});
