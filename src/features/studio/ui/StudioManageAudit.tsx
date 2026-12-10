import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { StudioAuditEntry } from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { getLanguage, localeTag } from '@/localization/languageStore';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Skeleton,
  Text,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { StudioSectionHeader } from '@/features/studio/ui/StudioPrimitives';

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(localeTag(getLanguage()));
}

export interface StudioManageAuditProps {
  repo: StudioAdminRepository;
}

export function StudioManageAudit({ repo }: StudioManageAuditProps) {
  const audit = useQuery<readonly StudioAuditEntry[], AppError>({
    queryKey: ['studio', 'audit'],
    queryFn: async () => {
      const result = await repo.listAudit();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  if (audit.isLoading) {
    return (
      <Card style={styles.card}>
        <Skeleton height={56} />
        <Skeleton height={56} />
        <Skeleton height={56} />
      </Card>
    );
  }

  if (audit.error) {
    return <ErrorState message={audit.error.safeMessage} onRetry={() => void audit.refetch()} />;
  }

  if (audit.data && audit.data.length > 0) {
    return (
      <Card style={styles.card}>
        <StudioSectionHeader
          title="Denetim Kayıtları"
          trailing={<Badge label={`${audit.data.length} kayıt`} tone="neutral" />}
        />
        {audit.data.map((entry, index) => (
          <View key={entry.id}>
            {index > 0 ? <View style={styles.divider} /> : null}
            <View style={styles.auditRow}>
              <View style={styles.flex1}>
                <Text variant="label" numberOfLines={1}>{entry.action}</Text>
                <Text variant="caption" tone="secondary" numberOfLines={2}>
                  {entry.targetType}
                  {entry.targetId ? ` · ${entry.targetId}` : ''} · {entry.actorName ?? 'Sistem'}
                </Text>
              </View>
              <Text variant="caption" tone="muted" tabular>
                {formatDate(entry.createdAt)}
              </Text>
            </View>
          </View>
        ))}
      </Card>
    );
  }

  return (
    <EmptyState
      title="Kayıt yok"
      description="Denetim kaydı henüz oluşmadı."
      icon="document-text-outline"
    />
  );
}

const styles = StyleSheet.create({
  card: { gap: SPACING.md },
  flex1: { flex: 1, minWidth: 0 },
  auditRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    paddingVertical: SPACING.sm,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#e0e0e0',
  },
});
