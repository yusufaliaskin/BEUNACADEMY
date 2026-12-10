import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { StudioContentReport } from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { getLanguage, localeTag } from '@/localization/languageStore';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Skeleton,
  Text,
  type BadgeTone,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { StudioStatusBanner } from '@/features/studio/ui/StudioPrimitives';
import { useWindowSizeClass } from '@/design-system/layout';

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(localeTag(getLanguage()));
}

function reportStatusBadge(status: StudioContentReport['status']): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'open':
      return { label: 'Açık', tone: 'warning' };
    case 'reviewing':
      return { label: 'İncelemede', tone: 'info' };
    case 'resolved':
      return { label: 'Çözüldü', tone: 'success' };
    case 'dismissed':
      return { label: 'Yok sayıldı', tone: 'neutral' };
    default:
      return { label: status, tone: 'neutral' };
  }
}

export interface StudioManageReportsProps {
  repo: StudioAdminRepository;
}

export function StudioManageReports({ repo }: StudioManageReportsProps) {
  const queryClient = useQueryClient();
  const { isNarrow } = useWindowSizeClass();
  const [reportBusyId, setReportBusyId] = useState<string | null>(null);
  const [reportMessage, setReportMessage] = useState<string | null>(null);
  const [reportMessageTone, setReportMessageTone] = useState<'info' | 'success' | 'danger'>('info');
  const [confirmDismiss, setConfirmDismiss] = useState<StudioContentReport | null>(null);

  const reports = useQuery<readonly StudioContentReport[], AppError>({
    queryKey: ['studio', 'reports'],
    queryFn: async () => {
      const result = await repo.listReports();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const resolveReport = async (reportId: string, status: 'resolved' | 'dismissed') => {
    if (reportBusyId) return;
    setReportBusyId(reportId);
    setReportMessage(null);
    try {
      const result = await repo.updateReport(reportId, status);
      if (!result.ok) {
        setReportMessage(result.error.safeMessage);
        setReportMessageTone('danger');
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'reports'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'audit'] }),
      ]);
    } finally {
      setReportBusyId(null);
    }
  };

  if (reports.isLoading) {
    return (
      <Card style={styles.card}>
        <Skeleton height={84} />
        <Skeleton height={84} />
      </Card>
    );
  }

  if (reports.error) {
    return <ErrorState message={reports.error.safeMessage} onRetry={() => void reports.refetch()} />;
  }

  if (reports.data && reports.data.length > 0) {
    return (
      <View style={styles.listStack}>
        {reportMessage ? (
          <StudioStatusBanner message={reportMessage} tone={reportMessageTone} />
        ) : null}
        {reports.data.map((report) => {
          const badge = reportStatusBadge(report.status);
          const isActionable = report.status === 'open' || report.status === 'reviewing';
          return (
            <Card key={report.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text variant="cardTitle" numberOfLines={1} style={styles.flex1}>
                  {report.category}
                </Text>
                <Badge label={badge.label} tone={badge.tone} />
              </View>
              <Text variant="bodySmall" tone="secondary" numberOfLines={4}>
                {report.message}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {report.reporterName ?? 'Kullanıcı'} · {formatDate(report.createdAt)}
              </Text>
              {isActionable ? (
                <View style={[styles.actionRow, isNarrow ? styles.actionColumn : null]}>
                  <Button
                    label="Çözüldü"
                    variant="secondary"
                    size="md"
                    loading={reportBusyId === report.id}
                    disabled={reportBusyId !== null}
                    onPress={() => void resolveReport(report.id, 'resolved')}
                    style={styles.flexAction}
                  />
                  <Button
                    label="Yok Say"
                    variant="ghost"
                    size="md"
                    disabled={reportBusyId !== null}
                    onPress={() => setConfirmDismiss(report)}
                    style={styles.flexAction}
                  />
                </View>
              ) : null}
            </Card>
          );
        })}

        <Dialog
          visible={confirmDismiss !== null}
          title="Bildirimi Yok Say"
          message="Bu içerik bildirimi kapatılarak yok sayıldı olarak işaretlenecek. Devam edilsin mi?"
          confirmLabel="Yok Say"
          destructive
          onConfirm={() => {
            const target = confirmDismiss;
            setConfirmDismiss(null);
            if (target) void resolveReport(target.id, 'dismissed');
          }}
          onCancel={() => setConfirmDismiss(null)}
        />
      </View>
    );
  }

  return (
    <EmptyState
      title="Bildirim yok"
      description="Kullanıcılardan gelen içerik hataları burada listelenir."
      icon="flag-outline"
    />
  );
}

const styles = StyleSheet.create({
  card: { gap: SPACING.md },
  listStack: { gap: SPACING.md },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  actionRow: { flexDirection: 'row', gap: SPACING.sm },
  actionColumn: { flexDirection: 'column' },
  flexAction: { flex: 1 },
  flex1: { flex: 1, minWidth: 0 },
});
