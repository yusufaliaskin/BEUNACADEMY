import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SPACING } from '@/design-system/tokens';
import {
  Badge, Button, Card, ErrorState, Header, Screen, Skeleton, Text, TextField,
} from '@/design-system/primitives';
import { useAuthGate } from '@/providers/AuthGateContext';
import {
  listAllSupportRequests, listSupportStudentNames, updateSupportRequest, type SupportCategory, type SupportRequest, type SupportStatus,
} from '@/features/support/data/supportRepository';

const CATEGORY_OPTIONS: { value: SupportCategory; label: string }[] = [
  { value: 'technical', label: 'Teknik sorun' },
  { value: 'feature', label: 'Özellik önerisi' },
  { value: 'account', label: 'Hesap' },
  { value: 'content', label: 'İçerik' },
  { value: 'other', label: 'Diğer' },
];

const STATUS_OPTIONS: { value: SupportStatus; label: string }[] = [
  { value: 'open', label: 'Açık' },
  { value: 'in_review', label: 'İncelemede' },
  { value: 'answered', label: 'Yanıtlandı' },
  { value: 'resolved', label: 'Çözüldü' },
  { value: 'closed', label: 'Kapatıldı' },
];

export function AdminSupportScreen() {
  const router = useRouter();
  const { session } = useAuthGate();
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | SupportStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | SupportCategory>('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<SupportRequest | null>(null);
  const [responseDraft, setResponseDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [studentNames, setStudentNames] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const items = await listAllSupportRequests();
      setRequests(items);
      setStudentNames(await listSupportStudentNames(items.map((item) => item.userId)));
      setError(null);
    } catch {
      setError('Talepler yüklenemedi. Yönetici yetkinizi doğrulayın.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const items = await listAllSupportRequests();
        if (active) setRequests(items);
        if (active) setStudentNames(await listSupportStudentNames(items.map((item) => item.userId)));
      } catch {
        if (active) setError('Talepler yüklenemedi. Yönetici yetkinizi doğrulayın.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => requests.filter((item) => {
    if (filter !== 'all' && item.status !== filter) return false;
    if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
    if (!search.trim()) return true;
    const needle = search.toLocaleLowerCase('tr-TR');
    return item.subject.toLocaleLowerCase('tr-TR').includes(needle)
      || item.description.toLocaleLowerCase('tr-TR').includes(needle)
      || (studentNames[item.userId] ?? '').toLocaleLowerCase('tr-TR').includes(needle);
  }).sort((a, b) => sortOrder === 'newest'
    ? b.createdAt.localeCompare(a.createdAt)
    : a.createdAt.localeCompare(b.createdAt)), [requests, filter, categoryFilter, search, studentNames, sortOrder]);

  const openRequest = (item: SupportRequest) => {
    setSelected(item);
    setResponseDraft(item.adminResponse ?? '');
  };

  const save = async (status?: SupportStatus) => {
    if (!selected) return;
    setBusy(true);
    try {
      await updateSupportRequest(selected.id, {
        ...(status ? { status } : {}),
        adminResponse: responseDraft.trim() ? responseDraft.trim() : null,
      });
      setSelected(null);
      await load();
    } catch {
      setError('Talep güncellenemedi.');
    } finally {
      setBusy(false);
    }
  };

  if (!session) return <Screen><Header title="Destek Yönetimi" showBack onBack={() => router.back()} /><ErrorState message="Yönetici oturumu gerekli." /></Screen>;

  return (
    <Screen scroll contentStyle={styles.container} testID="admin-support-screen">
      <Header title="Destek Yönetimi" showBack onBack={() => router.back()} />
      <TextField label="Ara" value={search} onChangeText={setSearch} placeholder="Konu veya açıklama" />
      <View style={styles.chips}>
        <Button label="Tümü" variant={filter === 'all' && categoryFilter === 'all' ? 'primary' : 'secondary'} size="md" onPress={() => { setFilter('all'); setCategoryFilter('all'); }} />
        {STATUS_OPTIONS.map((option) => (
          <Button
            key={option.value}
            label={option.label}
            variant={filter === option.value ? 'primary' : 'secondary'}
            size="md"
            onPress={() => setFilter(option.value)}
          />
        ))}
      </View>
      <View style={styles.chips}>
        <Button label="En yeni" variant={sortOrder === 'newest' ? 'primary' : 'secondary'} size="md" onPress={() => setSortOrder('newest')} />
        <Button label="En eski" variant={sortOrder === 'oldest' ? 'primary' : 'secondary'} size="md" onPress={() => setSortOrder('oldest')} />
      </View>
      <View style={styles.chips}>
        {CATEGORY_OPTIONS.map((option) => (
          <Button
            key={option.value}
            label={option.label}
            variant={categoryFilter === option.value ? 'primary' : 'secondary'}
            size="md"
            onPress={() => setCategoryFilter(option.value)}
          />
        ))}
      </View>
      {error ? <Text variant="caption" tone="danger">{error}</Text> : null}
      {loading ? <Card style={styles.card}><Skeleton height={80} /><Skeleton height={80} /></Card> : filtered.length === 0 ? (
        <Card style={styles.card}><Text variant="body" tone="secondary">Filtreye uyan talep yok.</Text></Card>
      ) : filtered.map((item) => (
        <Card key={item.id} style={styles.card} testID={`admin-support-request-${item.id}`}>
          <View style={styles.row}>
            <Text variant="label" style={styles.flex1}>{item.subject}</Text>
            <Badge label={STATUS_OPTIONS.find((s) => s.value === item.status)?.label ?? item.status} tone={item.status === 'resolved' ? 'success' : item.status === 'answered' ? 'accent' : 'neutral'} />
          </View>
          <Text variant="caption" tone="secondary">
            Talep No: {item.id.slice(0, 8).toUpperCase()} · Öğrenci: {studentNames[item.userId] ?? item.userId.slice(0, 8)} · {CATEGORY_OPTIONS.find((c) => c.value === item.category)?.label ?? item.category}
          </Text>
          <Text variant="caption" tone="muted">{item.createdAt.slice(0, 16).replace('T', ' ')}</Text>
          {selected?.id === item.id ? (
            <>
              <Text variant="body" tone="secondary">{item.description}</Text>
              <TextField
                label="Destek yanıtı"
                value={responseDraft}
                onChangeText={setResponseDraft}
                multiline
                numberOfLines={3}
              />
              <View style={styles.actions}>
                <Button label="Yanıtla" variant="primary" size="md" loading={busy} onPress={() => void save('answered')} />
                <Button label="İncelemede" variant="secondary" size="md" loading={busy} onPress={() => void save('in_review')} />
                <Button label="Çözüldü" variant="secondary" size="md" loading={busy} onPress={() => void save('resolved')} />
                <Button label="Kapat" variant="secondary" size="md" loading={busy} onPress={() => void save('closed')} />
                <Button label="Vazgeç" variant="ghost" size="md" disabled={busy} onPress={() => setSelected(null)} />
              </View>
            </>
          ) : (
            <Button label="Aç" variant="secondary" size="md" onPress={() => openRequest(item)} />
          )}
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.md },
  card: { gap: SPACING.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flex1: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
});
