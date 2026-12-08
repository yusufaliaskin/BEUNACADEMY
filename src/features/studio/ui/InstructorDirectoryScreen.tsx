import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppError } from '@/contracts/errors';
import {
  InstructorAdminRepository,
  type InstructorDirectoryEntry,
  type InstructorInvitationEntry,
} from '@/features/studio/data/instructorAdminRepository';
import { validatePersonName, isValidEmail } from '@/features/auth/domain/accountValidation';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Header,
  ListRow,
  Screen,
  Skeleton,
  Text,
  TextField,
} from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

export interface InstructorDirectoryScreenProps {
  readonly repo?: InstructorAdminRepository;
}

const STATUS_LABELS: Record<InstructorDirectoryEntry['accountStatus'], string> = {
  active: 'Etkin',
  invited: 'Davetli',
  suspended: 'Askıda',
  disabled: 'Devre dışı',
};

const INVITATION_LABELS: Record<InstructorInvitationEntry['status'], string> = {
  pending: 'Bekliyor',
  accepted: 'Kabul edildi',
  revoked: 'İptal edildi',
  expired: 'Süresi doldu',
};

export function InstructorDirectoryScreen({ repo }: InstructorDirectoryScreenProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const resolvedRepo = useMemo(() => repo ?? new InstructorAdminRepository(), [repo]);

  const instructors = useQuery<readonly InstructorDirectoryEntry[], AppError>({
    queryKey: ['studio', 'instructors'],
    queryFn: async () => {
      const result = await resolvedRepo.listInstructors();
      if (!result.ok) throw result.error;
      return result.data;
    },
    staleTime: 30_000,
  });
  const invitations = useQuery<readonly InstructorInvitationEntry[], AppError>({
    queryKey: ['studio', 'instructor-invitations'],
    queryFn: async () => {
      const result = await resolvedRepo.listInvitations();
      if (!result.ok) throw result.error;
      return result.data;
    },
    staleTime: 30_000,
  });

  const [promoteEmail, setPromoteEmail] = useState('');
  const [promoteNotice, setPromoteNotice] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteFirst, setInviteFirst] = useState('');
  const [inviteLast, setInviteLast] = useState('');
  const [inviteTitle, setInviteTitle] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<InstructorDirectoryEntry | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['studio', 'instructors'] });
    void queryClient.invalidateQueries({ queryKey: ['studio', 'instructor-invitations'] });
  };

  const promote = useMutation<string, AppError, string>({
    mutationFn: async (email) => {
      const result = await resolvedRepo.promoteExistingUser(email);
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: (outcome) => {
      setPromoteNotice(
        outcome === 'promoted'
          ? 'Kullanıcı eğitmen olarak yetkilendirildi.'
          : outcome === 'already_admin'
            ? 'Bu hesap zaten yönetici.'
            : outcome === 'not_found'
              ? 'Bu e-posta ile kayıtlı kullanıcı bulunamadı. Davet oluşturabilirsiniz.'
              : 'İşlem tamamlanamadı; hesap durumunu kontrol edin.',
      );
      if (outcome === 'promoted') setPromoteEmail('');
      refresh();
    },
    onError: (error) => setPromoteNotice(error.safeMessage),
  });

  const invite = useMutation({
    mutationFn: async () => {
      const name = validatePersonName({ firstName: inviteFirst, lastName: inviteLast });
      if (!name.ok) throw new Error(name.errors.firstName ?? name.errors.lastName ?? 'Ad ve soyad zorunludur.');
      if (!isValidEmail(inviteEmail)) throw new Error('Geçerli bir e-posta girin.');
      const result = await resolvedRepo.createInvitation({
        email: inviteEmail,
        firstName: name.firstName,
        lastName: name.lastName,
        title: inviteTitle || null,
      });
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: () => {
      setInviteOpen(false);
      setInviteEmail('');
      setInviteFirst('');
      setInviteLast('');
      setInviteTitle('');
      setInviteError(null);
      refresh();
    },
    onError: (error) => setInviteError(error instanceof Error ? error.message : 'Davet oluşturulamadı.'),
  });

  const revoke = useMutation<string, AppError, string>({
    mutationFn: async (profileId) => {
      const result = await resolvedRepo.revokeInstructor(profileId);
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: () => {
      setRevokeTarget(null);
      refresh();
    },
  });

  const toggleStatus = useMutation<boolean, AppError, InstructorDirectoryEntry>({
    mutationFn: async (entry) => {
      const result = await resolvedRepo.setAccountStatus(
        entry.id,
        entry.accountStatus === 'active' ? 'suspended' : 'active',
      );
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: refresh,
  });

  const cancelInvitation = useMutation<void, AppError, string>({
    mutationFn: async (id) => {
      const result = await resolvedRepo.cancelInvitation(id);
      if (!result.ok) throw result.error;
    },
    onSuccess: refresh,
  });

  const pendingInvites = (invitations.data ?? []).filter((entry) => entry.status === 'pending');

  return (
    <Screen scroll testID="instructor-directory-screen">
      <Header
        title="Eğitmenler"
        subtitle="Eğitmen yetkisi yalnızca yönetici tarafından verilir."
        showBack
        onBack={() => router.back()}
      />

      <Card style={styles.section}>
        <Text variant="sectionTitle">Mevcut kullanıcıyı eğitmen yap</Text>
        <Text variant="body" tone="secondary">
          Kayıtlı kullanıcı aynı hesabını ve öğrenme geçmişini koruyarak eğitmen yetkisi kazanır.
        </Text>
        <TextField
          label="E-posta"
          accessibilityLabel="Eğitmen e-posta adresi"
          placeholder="ornek@beun.edu.tr"
          value={promoteEmail}
          onChangeText={(value) => {
            setPromoteEmail(value);
            setPromoteNotice(null);
          }}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          error={promoteNotice}
          reserveMessageSpace
        />
        <Button
          label="Eğitmen Yetkisi Ver"
          variant="primary"
          size="lg"
          fullWidth
          loading={promote.isPending}
          disabled={!promoteEmail.trim() || promote.isPending}
          onPress={() => promote.mutate(promoteEmail)}
          testID="instructor-promote-button"
        />
        <Button
          label={inviteOpen ? 'Davet formunu kapat' : 'Yeni eğitmen daveti oluştur'}
          variant="secondary"
          size="md"
          fullWidth
          onPress={() => {
            setInviteOpen((prev) => !prev);
            setInviteError(null);
          }}
          testID="instructor-invite-toggle"
        />
        {inviteOpen ? (
          <View style={styles.formStack} testID="instructor-invite-form">
            <TextField
              label="Ad"
              accessibilityLabel="Eğitmen adı"
              value={inviteFirst}
              onChangeText={setInviteFirst}
              autoComplete="given-name"
            />
            <TextField
              label="Soyad"
              accessibilityLabel="Eğitmen soyadı"
              value={inviteLast}
              onChangeText={setInviteLast}
              autoComplete="family-name"
            />
            <TextField
              label="E-posta"
              accessibilityLabel="Davet e-posta adresi"
              value={inviteEmail}
              onChangeText={setInviteEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />
            <TextField
              label="Unvan (isteğe bağlı)"
              accessibilityLabel="Akademik unvan"
              value={inviteTitle}
              onChangeText={setInviteTitle}
            />
            {inviteError ? <Text variant="caption" tone="danger">{inviteError}</Text> : null}
            <Button
              label="Daveti Kaydet"
              variant="primary"
              size="lg"
              fullWidth
              loading={invite.isPending}
              disabled={invite.isPending}
              onPress={() => invite.mutate()}
              testID="instructor-invite-submit"
            />
            <Text variant="caption" tone="muted">
              Davet e-postası, güvenli sunucu görevi etkinleştirildikten sonra gönderilir.
            </Text>
          </View>
        ) : null}
      </Card>

      {pendingInvites.length > 0 ? (
        <Card style={styles.section} testID="instructor-pending-invitations">
          <Text variant="sectionTitle">Bekleyen davetler</Text>
          {pendingInvites.map((entry) => (
            <ListRow
              key={entry.id}
              title={`${entry.firstName} ${entry.lastName}`}
              subtitle={`${entry.email} · ${INVITATION_LABELS[entry.status]}`}
              trailing={
                <Button
                  label="İptal"
                  variant="ghost"
                  size="sm"
                  onPress={() => cancelInvitation.mutate(entry.id)}
                />
              }
            />
          ))}
        </Card>
      ) : null}

      <Card style={styles.section} testID="instructor-list">
        <Text variant="sectionTitle">Eğitmenler ve yetkililer</Text>
        {instructors.isLoading ? (
          <>
            <Skeleton height={64} />
            <Skeleton height={64} />
          </>
        ) : instructors.error ? (
          <ErrorState message={instructors.error.safeMessage} onRetry={() => void instructors.refetch()} />
        ) : (instructors.data ?? []).length === 0 ? (
          <EmptyState title="Henüz eğitmen yok" description="Bir kullanıcıyı yetkilendirerek başlayın." />
        ) : (
          (instructors.data ?? []).map((entry) => (
            <View key={entry.id} style={styles.directoryRow} testID={`instructor-row-${entry.id}`}>
              <ListRow
                title={entry.displayName ?? [entry.firstName, entry.lastName].filter(Boolean).join(' ') ?? 'İsimsiz hesap'}
                subtitle={`${entry.email ?? 'E-posta gizli'} · ${entry.courseCount} eğitim`}
                trailing={
                  <View style={styles.trailingStack}>
                    <Badge label={entry.role === 'admin' ? 'Yönetici' : 'Eğitmen'} tone="accent" />
                    <Badge label={STATUS_LABELS[entry.accountStatus]} tone={entry.accountStatus === 'active' ? 'success' : 'warning'} />
                  </View>
                }
              />
              {entry.role === 'instructor' ? (
                <View style={styles.actionRow}>
                  <Button
                    label={entry.accountStatus === 'active' ? 'Askıya al' : 'Etkinleştir'}
                    variant="secondary"
                    size="sm"
                    loading={toggleStatus.isPending}
                    onPress={() => toggleStatus.mutate(entry)}
                  />
                  <Button
                    label="Yetkiyi kaldır"
                    variant="ghost"
                    size="sm"
                    onPress={() => setRevokeTarget(entry)}
                  />
                </View>
              ) : null}
            </View>
          ))
        )}
      </Card>

      <Dialog
        visible={revokeTarget !== null}
        title="Eğitmen yetkisi kaldırılsın mı?"
        message={`${revokeTarget?.displayName ?? 'Bu kullanıcı'} kullanıcı paneline döner. Hazırladığı eğitimler ve sahiplik kaydı korunur; eğitimleri yönetici yeniden atayabilir.`}
        confirmLabel="Yetkiyi kaldır"
        destructive
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (revokeTarget) revoke.mutate(revokeTarget.id);
        }}
        testID="instructor-revoke-dialog"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACING.md },
  formStack: { gap: SPACING.md },
  directoryRow: { gap: SPACING.xs },
  trailingStack: { alignItems: 'flex-end', gap: SPACING.xs },
  actionRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: SPACING.sm, flexWrap: 'wrap' },
});
