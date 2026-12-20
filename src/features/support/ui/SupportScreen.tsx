import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import {
  Badge, Button, Card, Chip, EmptyState, ErrorState, Header, SafeKeyboardContainer, Screen, Skeleton, Text, TextField,
} from '@/design-system/primitives';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { isAppError } from '@/contracts/errors';
import { createUiOperationId } from '@/features/discovery/ui/catalogUiHelpers';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import {
  createSupportRequest, listMySupportRequests, type SupportCategory, type SupportRequest,
} from '../data/supportRepository';

const CATEGORIES: { value: SupportCategory; label: string }[] = [
  { value: 'technical', label: 'Teknik sorun' },
  { value: 'feature', label: 'Özellik önerisi' },
  { value: 'account', label: 'Hesap' },
  { value: 'content', label: 'İçerik' },
  { value: 'other', label: 'Diğer' },
];

const STATUS_LABELS: Record<string, string> = {
  open: 'Açık', in_review: 'İnceleniyor', in_progress: 'İşleniyor', answered: 'Yanıtlandı', resolved: 'Çözüldü', closed: 'Kapatıldı',
};

function statusBadgeTone(status: string): 'success' | 'accent' | 'neutral' {
  if (status === 'resolved' || status === 'answered') return 'success';
  if (status === 'open' || status === 'in_review' || status === 'in_progress') return 'accent';
  return 'neutral';
}

export function SupportScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { session } = useAuthGate();
  const userId = session?.user.id ?? null;
  const online = useOnlineStatus();
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<SupportCategory>('technical');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const submitLock = useRef(false);
  // One request key per distinct submission; retries of the same payload reuse it so the
  // server can deduplicate, and any edit starts a new submission attempt.
  const [submitRequestKey, setSubmitRequestKey] = useState<string | null>(null);
  const showSkeleton = useDelayedLoading(loading);

  const load = useCallback(async () => {
    if (!userId) { setLoading(false); return; }
    setLoading(true);
    try {
      setRequests(await listMySupportRequests(userId));
      setError(null);
    } catch {
      setError('Talepler yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    listMySupportRequests(userId)
      .then((items) => {
        if (active) {
          setRequests(items);
          setError(null);
        }
      })
      .catch(() => {
        if (active) setError('Talepler yüklenemedi.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const canSubmit = useMemo(
    () => Boolean(userId) && subject.trim().length >= 3 && description.trim().length >= 10 && !sending,
    [userId, subject, description, sending],
  );

  const submit = async () => {
    if (!userId || !canSubmit || submitLock.current) return;
    submitLock.current = true;
    const requestKey = submitRequestKey ?? createUiOperationId('support-request');
    if (!submitRequestKey) setSubmitRequestKey(requestKey);
    setSending(true);
    setSubmitError(null);
    try {
      await createSupportRequest(userId, { category, subject, description }, requestKey);
      setSubmitRequestKey(null);
      setSubject('');
      setDescription('');
      await load();
    } catch (error) {
      setSubmitError(
        isAppError(error) ? error.safeMessage : 'Talep gönderilemedi. Lütfen tekrar deneyin.',
      );
    } finally {
      submitLock.current = false;
      setSending(false);
    }
  };

  const editCategory = (next: SupportCategory) => {
    setCategory(next);
    setSubmitRequestKey(null);
  };
  const editSubject = (next: string) => {
    setSubject(next);
    setSubmitRequestKey(null);
  };
  const editDescription = (next: string) => {
    setDescription(next);
    setSubmitRequestKey(null);
  };

  return (
    <SafeKeyboardContainer>
      <Screen scroll maxWidth="reading" contentStyle={styles.container} testID="support-screen">
        <Header title="Destek Talepleri" showBack onBack={() => safeBack(router, '/settings')} />
        {!userId ? <ErrorState message="Talep oluşturmak için oturum açın." /> : (
          <>
            <Card style={styles.card}>
              <Text variant="cardTitle">Yeni Talep</Text>
              <Text variant="caption" tone="secondary">Kategori</Text>
              <View style={styles.chips}>
                {CATEGORIES.map((item) => (
                  <Chip
                    key={item.value}
                    label={item.label}
                    selected={category === item.value}
                    onPress={() => editCategory(item.value)}
                  />
                ))}
              </View>
              <TextField
                label="Konu"
                placeholder="Kısa ve açıklayıcı başlık"
                value={subject}
                onChangeText={editSubject}
                maxLength={160}
                reserveMessageSpace
              />
              <TextField
                label="Açıklama"
                placeholder="Karşılaştığınız durumu en az 10 karakterle açıklayın"
                value={description}
                onChangeText={editDescription}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                inputWrapperStyle={styles.descriptionInputWrapper}
                maxLength={4000}
                reserveMessageSpace
              />
              {submitError ? (
                <Text variant="caption" tone="danger" accessibilityRole="alert" testID="support-submit-error">
                  {submitError}
                </Text>
              ) : null}
              <Button
                label="Talebi Gönder"
                variant="primary"
                size="lg"
                fullWidth
                loading={sending}
                disabled={!canSubmit}
                onPress={() => void submit()}
                testID="support-submit"
              />
            </Card>
            <Text variant="sectionTitle">Taleplerim</Text>
            {!online && requests.length === 0 ? (
              <ErrorState
                message="İnternet bağlantısı yok. Destek talepleriniz bağlantı kurulduğunda yüklenecek."
                onRetry={() => void load()}
                testID="support-offline-state"
              />
            ) : showSkeleton && requests.length === 0 ? <Card style={styles.card}><Skeleton height={64} /></Card> : error && requests.length === 0 ? (
              <Card style={styles.card}>
                <Text variant="body" tone="danger">{error}</Text>
                <Text variant="caption" tone="secondary">Bağlantı kurulduğunda talepleriniz yeniden yüklenebilir.</Text>
                <Button label="Tekrar Dene" variant="secondary" onPress={() => void load()} testID="support-retry" />
              </Card>
            ) : (
              <>
                {!online ? (
                  <Text variant="caption" tone="secondary" accessibilityRole="status">
                    Çevrimdışısınız; daha önce yüklenen destek talepleri gösteriliyor.
                  </Text>
                ) : null}
                {error ? (
                  <Card style={styles.card}>
                    <Text variant="body" tone="danger" accessibilityRole="alert">{error}</Text>
                    <Text variant="caption" tone="secondary">Daha önce yüklenen talepleriniz gösterilmeye devam ediyor.</Text>
                    <Button label="Tekrar Dene" variant="secondary" onPress={() => void load()} testID="support-retry" />
                  </Card>
                ) : null}
                {requests.length === 0 ? (
                  <EmptyState
                    title="Henüz destek talebiniz yok"
                    description="Yukarıdaki formdan teknik sorun, içerik veya hesap talebi oluşturabilirsiniz."
                    icon="chatbubble-ellipses-outline"
                  />
                ) : requests.map((item) => (
                  <Card key={item.id} style={styles.card}>
                    <View style={styles.row}>
                      <Text variant="label" style={styles.flex1}>{item.subject}</Text>
                      <Badge
                        label={STATUS_LABELS[item.status] ?? 'Durum bilinmiyor'}
                        tone={statusBadgeTone(item.status)}
                      />
                    </View>
                    <Text variant="caption" tone="secondary">
                      Talep No: {item.id.slice(0, 8).toUpperCase()} · {CATEGORIES.find((c) => c.value === item.category)?.label ?? item.category} · {item.createdAt.slice(0, 10)}
                    </Text>
                    <Text variant="body" tone="secondary">{item.description}</Text>
                    {item.adminResponse ? (
                      <View
                        style={[
                          styles.response,
                          { backgroundColor: colors.brand.soft, borderColor: colors.border.subtle },
                        ]}
                      >
                        <Text variant="caption" tone="accent">Destek yanıtı</Text>
                        <Text variant="body">{item.adminResponse}</Text>
                      </View>
                    ) : null}
                  </Card>
                ))}
              </>
            )}
          </>
        )}
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  descriptionInputWrapper: {
    minHeight: 112,
    alignItems: 'flex-start',
    paddingVertical: SPACING.md,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flex1: { flex: 1, minWidth: 0 },
  response: {
    gap: SPACING.xs,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.thin,
  },
});
