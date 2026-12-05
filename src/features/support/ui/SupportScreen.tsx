import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Badge, Button, Card, ErrorState, Header, SafeKeyboardContainer, Screen, Skeleton, Text, TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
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
  open: 'Açık', in_review: 'İnceleniyor', answered: 'Yanıtlandı', resolved: 'Çözüldü', closed: 'Kapatıldı',
};

export function SupportScreen() {
  const router = useRouter();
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
        if (active) setRequests(items);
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
    if (!userId || !canSubmit) return;
    setSending(true);
    setError(null);
    try {
      await createSupportRequest(userId, { category, subject, description });
      setSubject('');
      setDescription('');
      await load();
    } catch {
      setError('Talep gönderilemedi. Lütfen tekrar deneyin.');
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeKeyboardContainer>
      <Screen scroll contentStyle={styles.container} testID="support-screen">
        <Header title="Destek Talepleri" showBack onBack={() => router.back()} />
        {!userId ? <ErrorState message="Talep oluşturmak için oturum açın." /> : (
          <>
            <Card style={styles.card}>
              <Text variant="cardTitle">Yeni Talep</Text>
              <View style={styles.chips}>
                {CATEGORIES.map((item) => (
                  <Button
                    key={item.value}
                    label={item.label}
                    variant={category === item.value ? 'primary' : 'secondary'}
                    size="md"
                    onPress={() => setCategory(item.value)}
                  />
                ))}
              </View>
              <TextField label="Konu" value={subject} onChangeText={setSubject} maxLength={160} />
              <TextField
                label="Açıklama"
                value={description}
                onChangeText={setDescription}
                multiline
                numberOfLines={4}
                maxLength={4000}
              />
              {error ? <Text variant="caption" tone="danger">{error}</Text> : null}
              <Button
                label="Talebi Gönder"
                variant="primary"
                size="lg"
                fullWidth
                loading={sending}
                disabled={!canSubmit}
                onPress={() => void submit()}
              />
            </Card>
            <Text variant="sectionTitle">Taleplerim</Text>
            {!online ? (
              <ErrorState
                message="İnternet bağlantısı yok. Destek talepleriniz bağlantı kurulduğunda yüklenecek."
                onRetry={() => void load()}
                testID="support-offline-state"
              />
            ) : loading ? <Card style={styles.card}><Skeleton height={64} /></Card> : error ? (
              <Card style={styles.card}>
                <Text variant="body" tone="danger">{error}</Text>
                <Text variant="caption" tone="secondary">Bağlantı kurulduğunda talepleriniz yeniden yüklenebilir.</Text>
                <Button label="Tekrar Dene" variant="secondary" onPress={() => void load()} testID="support-retry" />
              </Card>
            ) : requests.length === 0 ? (
              <Card style={styles.card}><Text variant="body" tone="secondary">Henüz bir destek talebiniz yok.</Text></Card>
            ) : requests.map((item) => (
              <Card key={item.id} style={styles.card}>
                <View style={styles.row}>
                  <Text variant="label" style={styles.flex1}>{item.subject}</Text>
                  <Badge label={STATUS_LABELS[item.status] ?? item.status} tone={item.status === 'resolved' ? 'success' : 'neutral'} />
                </View>
                <Text variant="caption" tone="secondary">
                  Talep No: {item.id.slice(0, 8).toUpperCase()} · {CATEGORIES.find((c) => c.value === item.category)?.label ?? item.category} · {item.createdAt.slice(0, 10)}
                </Text>
                <Text variant="body" tone="secondary">{item.description}</Text>
                {item.adminResponse ? (
                  <Card style={styles.response}>
                    <Text variant="caption" tone="accent">Destek yanıtı</Text>
                    <Text variant="body">{item.adminResponse}</Text>
                  </Card>
                ) : null}
              </Card>
            ))}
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
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flex1: { flex: 1 },
  response: { gap: SPACING.xs },
});
