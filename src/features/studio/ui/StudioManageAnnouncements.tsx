import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import type { StudioAnnouncement } from '@/features/studio/data/studioTypes';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';
import { getLanguage, localeTag } from '@/localization/languageStore';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Segment,
  Skeleton,
  Switch,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import {
  STUDIO_MULTILINE_WRAPPER,
  StudioSectionHeader,
  StudioStatusBanner,
} from '@/features/studio/ui/StudioPrimitives';

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(localeTag(getLanguage()));
}

function audienceLabel(audience: StudioAnnouncement['audience']): string {
  if (audience === 'students') return 'Kullanıcılar';
  if (audience === 'admins') return 'Yöneticiler';
  return 'Tümü';
}

export interface StudioManageAnnouncementsProps {
  repo: StudioAdminRepository;
}

export function StudioManageAnnouncements({ repo }: StudioManageAnnouncementsProps) {
  const queryClient = useQueryClient();
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementBody, setAnnouncementBody] = useState('');
  const [announcementAudience, setAnnouncementAudience] = useState<'all' | 'students' | 'admins'>('all');
  const [announcementPublished, setAnnouncementPublished] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [messageTone, setMessageTone] = useState<'info' | 'success' | 'danger'>('info');
  const [busy, setBusy] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState<StudioAnnouncement | null>(null);

  const announcements = useQuery<readonly StudioAnnouncement[], AppError>({
    queryKey: ['studio', 'announcements'],
    queryFn: async () => {
      const result = await repo.listAnnouncements();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const toggleAnnouncement = async (item: StudioAnnouncement) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await repo.updateAnnouncement(item.id, { published: !item.published });
      if (!result.ok) {
        setMessage(result.error.safeMessage);
        setMessageTone('danger');
        return;
      }
      setMessage(item.published ? 'Duyuru yayından kaldırıldı.' : 'Duyuru yayınlandı.');
      setMessageTone('success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'announcements'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'audit'] }),
      ]);
    } finally {
      setBusy(false);
    }
  };

  const executePublish = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await repo.createAnnouncement({
        title: announcementTitle.trim(),
        body: announcementBody.trim(),
        audience: announcementAudience,
        published: announcementPublished,
      });
      if (!result.ok) {
        setMessage(result.error.safeMessage);
        setMessageTone('danger');
        return;
      }
      setAnnouncementTitle('');
      setAnnouncementBody('');
      setMessage(`${announcementPublished ? 'Duyuru yayınlandı' : 'Duyuru taslağı kaydedildi'} · ${result.data.title}`);
      setMessageTone('success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['studio', 'announcements'] }),
        queryClient.invalidateQueries({ queryKey: ['studio', 'audit'] }),
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleRequestPublish = () => {
    if (busy) return;
    if (!announcementTitle.trim() || !announcementBody.trim()) {
      setMessage('Duyuru başlığı ve metni zorunludur.');
      setMessageTone('danger');
      return;
    }
    if (announcementPublished) {
      setConfirmPublish(true);
      return;
    }
    void executePublish();
  };

  return (
    <View style={styles.section}>
      <Card style={styles.card}>
        <StudioSectionHeader
          title="Yeni Duyuru"
          subtitle="Kullanıcılara veya yöneticilere duyuru yayınlayın."
        />
        <View style={styles.form}>
          <TextField
            label="Başlık"
            value={announcementTitle}
            onChangeText={setAnnouncementTitle}
            maxLength={200}
            reserveMessageSpace
          />
          <TextField
            label="Duyuru metni"
            value={announcementBody}
            onChangeText={setAnnouncementBody}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            inputWrapperStyle={STUDIO_MULTILINE_WRAPPER.md}
            maxLength={4000}
            reserveMessageSpace
          />
          <View style={styles.fieldGroup}>
            <Text variant="label">Hedef kitle</Text>
            <Segment
              options={[
                { value: 'all', label: 'Tümü' },
                { value: 'students', label: 'Kullanıcılar' },
                { value: 'admins', label: 'Yöneticiler' },
              ]}
              value={announcementAudience}
              onChange={(value) => setAnnouncementAudience(value as 'all' | 'students' | 'admins')}
            />
          </View>
          <Switch
            label="Yayında"
            description="Kapalıysa duyuru hedef kitleye gösterilmez; yönetici listesinde taslak olarak kalır."
            value={announcementPublished}
            onValueChange={setAnnouncementPublished}
          />
          {message ? <StudioStatusBanner message={message} tone={messageTone} /> : null}
          <Button
            label={announcementPublished ? 'Duyuru Yayınla' : 'Taslak Kaydet'}
            variant="primary"
            size="lg"
            fullWidth
            loading={busy}
            disabled={busy}
            onPress={handleRequestPublish}
            testID="studio-announcement-publish"
          />
        </View>
      </Card>

      {announcements.isLoading ? (
        <Card style={styles.card}>
          <Skeleton height={80} />
          <Skeleton height={80} />
        </Card>
      ) : announcements.error ? (
        <ErrorState message={announcements.error.safeMessage} onRetry={() => void announcements.refetch()} />
      ) : announcements.data && announcements.data.length > 0 ? (
        <View style={styles.listStack}>
          {announcements.data.map((item) => (
            <Card key={item.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text variant="cardTitle" numberOfLines={2} style={styles.flex1}>
                  {item.title}
                </Text>
                <Badge
                  label={item.published ? 'Yayında' : 'Taslak'}
                  tone={item.published ? 'success' : 'neutral'}
                />
              </View>
              <Text variant="bodySmall" tone="secondary" numberOfLines={4}>
                {item.body}
              </Text>
              <View style={styles.metaFooter}>
                <Text variant="caption" tone="muted" numberOfLines={1} style={styles.flex1}>
                  {audienceLabel(item.audience)} · {formatDate(item.publishAt ?? item.createdAt)}
                </Text>
                <Button
                  label={item.published ? 'Yayından Kaldır' : 'Yayınla'}
                  variant={item.published ? 'ghost' : 'secondary'}
                  size="md"
                  loading={busy}
                  onPress={() => setConfirmToggle(item)}
                  accessibilityLabel={`${item.title} duyurusunu ${item.published ? 'yayından kaldır' : 'yayınla'}`}
                />
              </View>
            </Card>
          ))}
        </View>
      ) : (
        <EmptyState title="Duyuru yok" description="Henüz yayınlanmış duyuru bulunmuyor." icon="megaphone-outline" />
      )}

      <Dialog
        visible={confirmPublish}
        title="Duyuruyu Yayınla"
        message={`"${announcementTitle.trim()}" duyurusu "${audienceLabel(announcementAudience)}" hedef kitlesi için hemen yayınlanacak. Devam edilsin mi?`}
        confirmLabel="Yayınla"
        onConfirm={() => {
          setConfirmPublish(false);
          void executePublish();
        }}
        onCancel={() => setConfirmPublish(false)}
      />

      <Dialog
        visible={confirmToggle !== null}
        title={confirmToggle?.published ? 'Duyuruyu Yayından Kaldır' : 'Duyuruyu Yayınla'}
        message={
          confirmToggle
            ? confirmToggle.published
              ? `"${confirmToggle.title}" hedef kitleden gizlenecek ve taslak durumuna alınacak.`
              : `"${confirmToggle.title}" hedef kitleye görünür hale gelecek.`
            : ''
        }
        confirmLabel={confirmToggle?.published ? 'Yayından Kaldır' : 'Yayınla'}
        destructive={Boolean(confirmToggle?.published)}
        onConfirm={() => {
          const target = confirmToggle;
          setConfirmToggle(null);
          if (target) void toggleAnnouncement(target);
        }}
        onCancel={() => setConfirmToggle(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACING.md },
  card: { gap: SPACING.md },
  form: { gap: SPACING.md },
  fieldGroup: { gap: SPACING.xs },
  listStack: { gap: SPACING.md },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  metaFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  flex1: { flex: 1, minWidth: 0 },
});
