import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppError } from '@/contracts/errors';
import type { UserRole } from '@/contracts/models';
import {
  AdminUsersRepository,
  type AdminUserDetail,
  type AdminUserSummary,
  type AccountStatus,
} from '@/features/studio/data/adminUsersRepository';
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  Screen,
  Skeleton,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { getLanguage, localeTag } from '@/localization/languageStore';

export interface UserManagementScreenProps {
  readonly repo?: AdminUsersRepository;
}

const ROLE_LABELS: Record<UserRole, string> = { user: 'Kullanıcı', instructor: 'Eğitmen', admin: 'Yönetici' };
const STATUS_LABELS: Record<AccountStatus, string> = {
  active: 'Etkin',
  invited: 'Davetli',
  suspended: 'Askıda',
  disabled: 'Devre dışı',
};
const ROLE_FILTERS: readonly { value: UserRole | null; label: string }[] = [
  { value: null, label: 'Tümü' },
  { value: 'user', label: 'Kullanıcı' },
  { value: 'instructor', label: 'Eğitmen' },
  { value: 'admin', label: 'Yönetici' },
];

export function UserManagementScreen({ repo }: UserManagementScreenProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuthGate();
  const accountId = session?.user.id ?? 'anon';
  const resolvedRepo = useMemo(() => repo ?? new AdminUsersRepository(), [repo]);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRole | null>(null);
  const [selected, setSelected] = useState<AdminUserSummary | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const users = useInfiniteQuery({
    queryKey: ['account', accountId, 'studio', 'users', appliedSearch, roleFilter],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const result = await resolvedRepo.listUsers({
        search: appliedSearch,
        role: roleFilter,
        limit: 50,
        offset: pageParam,
      });
      if (!result.ok) throw result.error;
      return result.data;
    },
    getNextPageParam: (last, pages) => (last.length === 50 ? pages.length * 50 : undefined),
  });

  const detail = useQuery<AdminUserDetail, AppError>({
    queryKey: ['account', accountId, 'studio', 'user-detail', selected?.id],
    enabled: Boolean(selected?.id),
    queryFn: async () => {
      const result = await resolvedRepo.getUserDetail(selected!.id);
      if (!result.ok) throw result.error;
      return result.data;
    },
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['account', accountId, 'studio', 'users'] });
    void queryClient.invalidateQueries({ queryKey: ['account', accountId, 'studio', 'user-detail', selected?.id] });
  };

  const setStatus = useMutation<boolean, AppError, AccountStatus>({
    mutationFn: async (status) => {
      if (!selected) return false;
      const result = await resolvedRepo.setAccountStatus(selected.id, status);
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: (_data, status) => {
      setSelected((prev) => (prev ? { ...prev, accountStatus: status } : prev));
      setNotice('Hesap durumu güncellendi.');
      refresh();
    },
    onError: (error) => setNotice(error.safeMessage),
  });

  const promote = useMutation<string, AppError, void>({
    mutationFn: async () => {
      if (!selected?.email) throw new AppError({ code: 'VALIDATION', messageKey: 'admin.emailMissing', safeMessage: 'Kullanıcının e-posta adresi yok.' });
      const result = await resolvedRepo.promoteInstructor(selected.email);
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: (outcome) => {
      if (outcome === 'promoted') {
        setSelected((prev) => (prev ? { ...prev, role: 'instructor' } : prev));
      }
      setNotice(outcome === 'promoted' ? 'Kullanıcı eğitmen olarak yetkilendirildi.' : 'Rol değiştirilemedi.');
      refresh();
    },
    onError: (error) => setNotice(error.safeMessage),
  });

  const revoke = useMutation<string, AppError, void>({
    mutationFn: async () => {
      if (!selected) throw new AppError({ code: 'VALIDATION', messageKey: 'admin.userMissing', safeMessage: 'Kullanıcı seçilmedi.' });
      const result = await resolvedRepo.revokeInstructor(selected.id);
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: () => {
      setSelected((prev) => (prev ? { ...prev, role: 'user' } : prev));
      setNotice('Eğitmen yetkisi kaldırıldı; eğitimler korunur.');
      refresh();
    },
    onError: (error) => setNotice(error.safeMessage),
  });

  const rows = users.data?.pages.flatMap((page) => page) ?? [];

  return (
    <Screen scroll testID="user-management-screen">
      <Header title="Kullanıcı Yönetimi" showBack onBack={() => safeBack(router, '/studio')} />
      <Text variant="bodySmall" tone="secondary">Roller, hesap durumu ve öğrenme özeti</Text>

      <Card style={styles.card}>
        <TextField
          label="Kullanıcı ara"
          accessibilityLabel="Kullanıcı ara"
          placeholder="Ad, soyad veya e-posta"
          value={search}
          onChangeText={setSearch}
          returnKeyType="search"
          onSubmitEditing={() => setAppliedSearch(search)}
        />
        <Button label="Ara" variant="secondary" size="md" fullWidth onPress={() => setAppliedSearch(search)} />
        <View style={styles.filterRow} accessibilityRole="radiogroup" accessibilityLabel="Rol filtresi">
          {ROLE_FILTERS.map((filter) => (
            <Button
              key={filter.label}
              label={filter.label}
              variant={roleFilter === filter.value ? 'primary' : 'secondary'}
              size="sm"
              onPress={() => setRoleFilter(filter.value)}
              accessibilityLabel={`${filter.label} filtresi${roleFilter === filter.value ? ' (seçili)' : ''}`}
            />
          ))}
        </View>
        {notice ? <Text variant="caption" tone="muted">{notice}</Text> : null}
      </Card>

      <Card style={styles.card} testID="user-management-list">
        {users.isLoading ? (
          <>
            <Skeleton height={64} />
            <Skeleton height={64} />
          </>
        ) : users.error && rows.length === 0 ? (
          <ErrorState message={(users.error as AppError).safeMessage ?? 'Kullanıcılar yüklenemedi.'} onRetry={() => void users.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Kullanıcı bulunamadı" description="Arama veya filtreleri değiştirin." icon="people-outline" />
        ) : (
          rows.map((user, index) => (
            <View key={user.id} style={styles.userRow}>
              {index > 0 ? <Divider /> : null}
              <View style={styles.userHeading}>
                <Text variant="cardTitle">{user.displayName ?? ([user.firstName, user.lastName].filter(Boolean).join(' ') || 'İsimsiz hesap')}</Text>
                <Badge label={STATUS_LABELS[user.accountStatus]} tone={user.accountStatus === 'active' ? 'success' : 'warning'} />
              </View>
              <Text variant="bodySmall" tone="secondary">{user.email ?? 'E-posta gizli'} · {user.enrollmentCount} eğitim</Text>
              <View style={styles.badges}>
                  <Badge label={ROLE_LABELS[user.role]} tone="accent" />
              </View>
              <Button label="Kullanıcı detayını aç" variant="ghost" size="sm" style={styles.rowAction}
                accessibilityLabel={`${user.displayName ?? user.email ?? 'Kullanıcı'} detayını aç`}
                testID={`admin-user-row-${user.id}`} onPress={() => { setNotice(null); setSelected(user); }} />
            </View>
          ))
        )}
        {users.error && rows.length > 0 ? (
          <View style={styles.inlineError}>
            <Text variant="caption" tone="danger" accessibilityRole="alert">
              {(users.error as AppError).safeMessage ?? 'Sonraki sayfa yüklenemedi.'}
            </Text>
            <Button
              label="Tekrar dene"
              variant="secondary"
              size="sm"
              onPress={() => void users.fetchNextPage()}
              testID="admin-users-next-page-retry"
            />
          </View>
        ) : null}
        {users.hasNextPage ? (
          <Button
            label="Daha fazla yükle"
            variant="secondary"
            size="md"
            fullWidth
            loading={users.isFetchingNextPage}
            onPress={() => void users.fetchNextPage()}
          />
        ) : null}
      </Card>

      <BottomSheet
        visible={selected !== null}
        title="Kullanıcı Detayı"
        onClose={() => setSelected(null)}
        testID="admin-user-detail-sheet"
      >
        <View style={styles.detailStack}>
          <Text variant="cardTitle">{selected?.displayName ?? 'İsimsiz hesap'}</Text>
          <Text variant="caption" tone="secondary">{selected?.email ?? 'E-posta gizli'}</Text>
          {detail.isLoading ? <Skeleton height={80} /> : null}
          {detail.error ? (
            <View style={styles.inlineError}>
              <Text variant="caption" tone="danger" accessibilityRole="alert">
                {(detail.error as AppError).safeMessage ?? 'Kullanıcı detayı yüklenemedi.'}
              </Text>
              <Button
                label="Tekrar dene"
                variant="secondary"
                size="sm"
                onPress={() => void detail.refetch()}
                testID="admin-user-detail-retry"
              />
            </View>
          ) : null}
          {detail.data ? (
            <View style={styles.statsGrid}>
              <Stat label="Eğitim" value={detail.data.enrollments} />
              <Stat label="Tamamlanan ders" value={detail.data.completedLessons} />
              <Stat label="Quiz" value={detail.data.quizAttempts} />
              <Stat label="Final" value={detail.data.finalAttempts} />
              <Stat label="Sahip kurs" value={detail.data.ownedCourses} />
              <Stat label="Atanan kurs" value={detail.data.assignedCourses} />
            </View>
          ) : null}
          {detail.data ? (
            <Text variant="caption" tone="muted">
              Son giriş: {detail.data.lastSignInAt ? new Date(detail.data.lastSignInAt).toLocaleString(localeTag(getLanguage())) : 'Bilinmiyor'}
            </Text>
          ) : null}
          {notice ? <Text variant="caption" tone="muted">{notice}</Text> : null}
          <View style={styles.actions}>
            {selected?.role === 'user' ? (
              <Button
                label="Eğitmen Yetkisi Ver"
                variant="primary"
                size="md"
                loading={promote.isPending}
                onPress={() => promote.mutate()}
                accessibilityLabel={`${selected?.displayName ?? 'Bu kullanıcı'} için eğitmen yetkisi ver`}
              />
            ) : null}
            {selected?.role === 'instructor' ? (
              <Button
                label="Yetkiyi Kaldır"
                variant="ghost"
                size="md"
                loading={revoke.isPending}
                onPress={() => revoke.mutate()}
                accessibilityLabel={`${selected?.displayName ?? 'Bu kullanıcı'} eğitmen yetkisini kaldır`}
              />
            ) : null}
            <Button
              label={selected?.accountStatus === 'active' ? 'Askıya Al' : 'Etkinleştir'}
              variant="secondary"
              size="md"
              loading={setStatus.isPending}
              disabled={selected?.role === 'admin'}
              onPress={() => setStatus.mutate(selected?.accountStatus === 'active' ? 'suspended' : 'active')}
              accessibilityLabel={selected?.accountStatus === 'active'
                ? `${selected?.displayName ?? 'Bu kullanıcı'} hesabı askıya al`
                : `${selected?.displayName ?? 'Bu kullanıcı'} hesabı etkinleştir`}
            />
          </View>
        </View>
      </BottomSheet>
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.stat}>
      <Text variant="caption" tone="secondary">{label}</Text>
      <Text variant="cardTitle">{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  userRow: { gap: SPACING.xs },
  userHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm },
  rowAction: { alignSelf: 'flex-start' },
  card: { gap: SPACING.md },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: SPACING.xs },
  detailStack: { gap: SPACING.md },
  inlineError: { gap: SPACING.xs, alignItems: 'flex-start' },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.lg },
  stat: { minWidth: 96, gap: SPACING.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
});
