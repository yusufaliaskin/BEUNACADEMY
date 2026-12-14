import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppError } from '@/contracts/errors';
import {
  InstructorAdminRepository,
  type InstructorDirectoryEntry,
  type InstructorInvitationEntry,
} from '@/features/studio/data/instructorAdminRepository';
import { validatePersonName, isValidEmail } from '@/features/auth/domain/accountValidation';
import {
  Badge,
  BottomSheet,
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
import { useManagedCourses } from '@/features/studio/hooks/useStudio';
import { SupabaseStudioRepository } from '@/features/studio/data/supabaseStudioRepository';
import type { CourseSummary, UserId } from '@/contracts/models';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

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

/**
 * Used only when the send result is genuinely unknown. The repository maps the Edge Function tokens
 * (`invite_rate_limited`, `invitation_already_delivered`, `invite_delivery_unconfirmed`) onto their
 * own copy, so this sentence stays a last resort rather than the default for every failed send.
 */
const UNKNOWN_DELIVERY_NOTICE = 'Davet kaydedildi ancak e-posta teslimi doğrulanamadı. Tekrar göndermeden önce e-posta adresini ve davet durumunu doğrulayın; emin değilseniz kurumsal yöneticinizle iletişime geçin.';
/**
 * A REJECTED `resendInvitation` call is not a mapped Result error: it means the request itself never
 * completed (transport or SDK failure), so the delivery effect is unproven and the cause carries no
 * user-facing meaning. It gets its own sentence instead of borrowing the last-resort one above.
 */
const SEND_UNPROVEN_NOTICE = 'Davet kaydı oluşturuldu ancak gönderim isteği tamamlanamadı. Bağlantınızı kontrol edip yeniden deneyebilirsiniz; davet kaydı korundu.';
const LOCKED_RESEND_HINT = 'Bu davet için yeniden gönderim kapalı.';

type InviteOutcome =
  | { readonly sent: true; readonly invitationId: string }
  | { readonly sent: false; readonly invitationId: string; readonly notice: string; readonly retryable: boolean };

interface ActionFeedback {
  readonly tone: 'warning' | 'danger';
  readonly text: string;
}

export function InstructorDirectoryScreen({ repo }: InstructorDirectoryScreenProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuthGate();
  const accountId = (session?.user.id ?? null) as UserId | null;
  const resolvedRepo = useMemo(() => repo ?? new InstructorAdminRepository(), [repo]);
  const managedCourses = useManagedCourses(useMemo(() => new SupabaseStudioRepository(), []), accountId);
  const instructorKey = ['account', accountId ?? 'anonymous', 'studio', 'instructors'];
  const invitationKey = ['account', accountId ?? 'anonymous', 'studio', 'instructor-invitations'];

  const instructors = useQuery<readonly InstructorDirectoryEntry[], AppError>({
    queryKey: instructorKey,
    enabled: Boolean(accountId),
    queryFn: async () => {
      const result = await resolvedRepo.listInstructors();
      if (!result.ok) throw result.error;
      return result.data;
    },
    staleTime: 30_000,
  });
  const invitations = useQuery<readonly InstructorInvitationEntry[], AppError>({
    queryKey: invitationKey,
    enabled: Boolean(accountId),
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
  const [inviteExpertise, setInviteExpertise] = useState('');
  const [inviteBio, setInviteBio] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<InstructorDirectoryEntry | null>(null);
  const [editTarget, setEditTarget] = useState<InstructorDirectoryEntry | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editExpertise, setEditExpertise] = useState('');
  const [editBio, setEditBio] = useState('');
  const [assignTarget, setAssignTarget] = useState<InstructorDirectoryEntry | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<ActionFeedback | null>(null);
  const [inviteAction, setInviteAction] = useState<{ kind: 'resend' | 'cancel'; id: string } | null>(null);
  const [lockedInvitations, setLockedInvitations] = useState<Readonly<Record<string, string>>>({});
  const showInstructorsSkeleton = useDelayedLoading(instructors.isLoading);
  const showInvitationsSkeleton = useDelayedLoading(invitations.isLoading);

  const reportDone = (text: string) => {
    setActionFeedback(null);
    setActionNotice(text);
  };
  const reportProblem = (feedback: ActionFeedback) => {
    setActionNotice(null);
    setActionFeedback(feedback);
  };
  const lockInvitation = (id: string, reason: string) => setLockedInvitations((prev) => ({ ...prev, [id]: reason }));
  const unlockInvitation = (id: string) => setLockedInvitations((prev) => {
    if (prev[id] === undefined) return prev;
    const next = { ...prev };
    delete next[id];
    return next;
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: instructorKey });
    void queryClient.invalidateQueries({ queryKey: invitationKey });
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

  const invite = useMutation<InviteOutcome, Error, void>({
    mutationFn: async () => {
      const name = validatePersonName({ firstName: inviteFirst, lastName: inviteLast });
      if (!name.ok) throw new Error(name.errors.firstName ?? name.errors.lastName ?? 'Ad ve soyad zorunludur.');
      if (!isValidEmail(inviteEmail)) throw new Error('Geçerli bir e-posta girin.');
      const result = await resolvedRepo.createInvitation({
        email: inviteEmail,
        firstName: name.firstName,
        lastName: name.lastName,
        title: inviteTitle || null,
        expertise: inviteExpertise || null,
        bio: inviteBio || null,
      });
      if (!result.ok) throw result.error;
      const invitationId = result.data.id;
      // A rejection here is not a Result error: the repository maps every server outcome into `err(...)`
      // and only throws when the request itself failed. Discarding that cause (`catch(() => null)`) made
      // the last-resort sentence the default for every crash and turned retryability into a guess, so a
      // provably terminal thrown outcome was offered as retryable. Preserve it instead.
      const delivery = await resolvedRepo.resendInvitation(invitationId).catch((cause: unknown) => ({
        ok: false as const,
        error: cause instanceof AppError
          ? cause
          : new AppError({
            code: 'UNKNOWN',
            messageKey: 'studio.invitationSendUnproven',
            safeMessage: SEND_UNPROVEN_NOTICE,
            retryable: true,
          }),
      }));
      if (delivery.ok) return { sent: true, invitationId };
      return {
        sent: false,
        invitationId,
        notice: delivery.error.safeMessage || UNKNOWN_DELIVERY_NOTICE,
        retryable: delivery.error.retryable,
      };
    },
    onSuccess: (outcome) => {
      // A refused first send is a server decision about DELIVERY, not about the draft. Closing the form
      // and clearing every field destroyed a correct e-mail address on a failure the operator could not
      // cause and could not fix by retyping (the schema-gap refusal is exactly that: the held batch).
      // Keep the draft until the send actually succeeds; the stale validation line still clears.
      setInviteError(null);
      if (outcome.sent) {
        setInviteOpen(false);
        setInviteEmail('');
        setInviteFirst('');
        setInviteLast('');
        setInviteTitle('');
        setInviteExpertise('');
        setInviteBio('');
        reportDone('Davet e-postası gönderildi.');
      } else {
        // Non-retryable outcomes still lock the row: the refusal is about this invitation, and a second
        // send is the non-idempotent action the claim guard exists to prevent. refresh() runs on both
        // branches so a delivered/cancelled row leaves the pending list either way.
        if (!outcome.retryable) lockInvitation(outcome.invitationId, outcome.notice);
        reportProblem({ tone: outcome.retryable ? 'warning' : 'danger', text: outcome.notice });
      }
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

  const saveInstructor = useMutation<boolean, AppError, void>({
    mutationFn: async () => {
      if (!editTarget) return false;
      const result = await resolvedRepo.updateInstructorProfile(editTarget.id, {
        title: editTitle || null,
        expertise: editExpertise || null,
        bio: editBio || null,
      });
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: () => {
      setEditTarget(null);
      refresh();
    },
  });

  const assignCourse = useMutation<boolean, AppError, string>({
    mutationFn: async (courseId) => {
      if (!assignTarget) return false;
      const result = await resolvedRepo.assignCourseInstructor(courseId, assignTarget.id);
      if (!result.ok) throw result.error;
      return result.data;
    },
    onSuccess: (assigned) => {
      if (assigned) reportDone('Eğitim eğitmene atandı.');
      else reportProblem({ tone: 'danger', text: 'Atama yapılamadı; eğitim veya eğitmen uygun değil.' });
      setAssignTarget(null);
      refresh();
    },
    onError: (error) => reportProblem({ tone: 'danger', text: error.safeMessage }),
  });

  const resendInvitation = useMutation<void, AppError, string>({
    mutationFn: async (id) => {
      const result = await resolvedRepo.resendInvitation(id);
      if (!result.ok) throw result.error;
    },
    onSuccess: (_sent, id) => {
      // A send that went through disproves any earlier terminal verdict for this row.
      unlockInvitation(id);
      reportDone('Davet yeniden gönderildi.');
      refresh();
    },
    onError: (error, id) => {
      // Retryable outcomes keep the resend control live; a proven terminal outcome must not offer
      // another send, otherwise the admin re-fires a request the backend has already locked.
      if (!error.retryable) lockInvitation(id, error.safeMessage);
      reportProblem({ tone: error.retryable ? 'warning' : 'danger', text: error.safeMessage });
      refresh();
    },
    onSettled: () => setInviteAction(null),
  });

  const cancelInvitation = useMutation<void, AppError, string>({
    mutationFn: async (id) => {
      const result = await resolvedRepo.cancelInvitation(id);
      if (!result.ok) throw result.error;
    },
    onSuccess: (_cancelled, id) => {
      unlockInvitation(id);
      reportDone('Davet iptal edildi.');
      refresh();
    },
    onError: (error) => reportProblem({ tone: 'danger', text: error.safeMessage }),
    onSettled: () => setInviteAction(null),
  });

  const invitationEntries = invitations.data ?? [];

  return (
    <Screen scroll maxWidth="reading" testID="instructor-directory-screen">
      <Header
        title="Eğitmenler"
        subtitle="Eğitmen yetkisi yalnızca yönetici tarafından verilir."
        showBack
        onBack={() => safeBack(router, '/studio')}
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
            <TextField label="Uzmanlık (isteğe bağlı)" accessibilityLabel="Uzmanlık alanı" value={inviteExpertise} onChangeText={setInviteExpertise} />
            <TextField label="Biyografi (isteğe bağlı)" accessibilityLabel="Biyografi" value={inviteBio} onChangeText={setInviteBio} multiline />
            {inviteError ? <Text variant="caption" tone="danger" accessibilityRole="alert">{inviteError}</Text> : null}
            <Button
              label="Davet Gönder"
              variant="primary"
              size="lg"
              fullWidth
              loading={invite.isPending}
              disabled={invite.isPending}
              onPress={() => invite.mutate()}
              testID="instructor-invite-submit"
            />
          </View>
        ) : null}
      </Card>

      {invitationEntries.length > 0 || showInvitationsSkeleton || invitations.error ? (
        <Card style={styles.section} testID="instructor-pending-invitations">
          <Text variant="sectionTitle">Eğitmen davetleri</Text>
          {invitations.error ? <ErrorState message={invitations.error.safeMessage} onRetry={() => void invitations.refetch()} /> : null}
          {showInvitationsSkeleton ? (
            <>
              <Skeleton height={64} testID="instructor-invitations-loading" />
              <Skeleton height={64} />
            </>
          ) : null}
          {showInvitationsSkeleton ? null : invitationEntries.map((entry) => {
            const lockedReason = lockedInvitations[entry.id];
            return (
              <ListRow
                key={entry.id}
                title={`${entry.firstName} ${entry.lastName}`}
                subtitle={`${entry.email} · ${INVITATION_LABELS[entry.status]}`}
                trailing={entry.status === 'pending' ? (
                  <View style={styles.inviteActions}>
                    <Button
                      label="Yeniden gönder"
                      variant="secondary"
                      size="sm"
                      loading={inviteAction?.kind === 'resend' && inviteAction.id === entry.id && resendInvitation.isPending}
                      disabled={inviteAction !== null || lockedReason !== undefined}
                      accessibilityHint={lockedReason ? LOCKED_RESEND_HINT : undefined}
                      onPress={() => {
                        setInviteAction({ kind: 'resend', id: entry.id });
                        resendInvitation.mutate(entry.id);
                      }}
                      accessibilityLabel={`${entry.firstName} ${entry.lastName} davetini yeniden gönder`}
                    />
                    <Button
                      label="İptal"
                      variant="ghost"
                      size="sm"
                      loading={inviteAction?.kind === 'cancel' && inviteAction.id === entry.id && cancelInvitation.isPending}
                      disabled={inviteAction !== null}
                      onPress={() => {
                        setInviteAction({ kind: 'cancel', id: entry.id });
                        cancelInvitation.mutate(entry.id);
                      }}
                      accessibilityLabel={`${entry.firstName} ${entry.lastName} davetini iptal et`}
                    />
                  </View>
                ) : undefined}
              />
            );
          })}
        </Card>
      ) : null}

      <Card style={styles.section} testID="instructor-list">
        <Text variant="sectionTitle">Eğitmenler ve yetkililer</Text>
        {showInstructorsSkeleton ? (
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
                <View style={styles.actionRow} accessibilityRole="toolbar" accessibilityLabel={`${entry.firstName} ${entry.lastName} işlemleri`}>
                  <Button
                    label="Profili düzenle"
                    variant="ghost"
                    size="sm"
                    onPress={() => {
                      setEditTarget(entry);
                      setEditTitle(entry.instructorTitle ?? '');
                      setEditExpertise(entry.expertise ?? '');
                      setEditBio(entry.bio ?? '');
                    }}
                    accessibilityLabel={`${entry.firstName} ${entry.lastName} profilini düzenle`}
                  />
                  <Button
                    label="Eğitim ata"
                    variant="ghost"
                    size="sm"
                    onPress={() => setAssignTarget(entry)}
                    accessibilityLabel={`${entry.firstName} ${entry.lastName} eğitimi ata`}
                  />
                  <Button
                    label={entry.accountStatus === 'active' ? 'Askıya al' : 'Etkinleştir'}
                    variant="secondary"
                    size="sm"
                    loading={toggleStatus.isPending}
                    onPress={() => toggleStatus.mutate(entry)}
                    accessibilityLabel={`${entry.firstName} ${entry.lastName} hesabı ${entry.accountStatus === 'active' ? 'askıya al' : 'etkinleştir'}`}
                  />
                  <Button
                    label="Yetkiyi kaldır"
                    variant="ghost"
                    size="sm"
                    onPress={() => setRevokeTarget(entry)}
                    accessibilityLabel={`${entry.firstName} ${entry.lastName} eğitmen yetkisini kaldır`}
                  />
                </View>
              ) : null}
            </View>
          ))
        )}
      </Card>

      {actionNotice ? (
        <Text variant="caption" tone="success" accessibilityLiveRegion="polite" testID="instructor-action-notice">
          {actionNotice}
        </Text>
      ) : null}
      {actionFeedback ? (
        <Text variant="caption" tone={actionFeedback.tone} accessibilityRole="alert" testID="instructor-action-error">
          {actionFeedback.text}
        </Text>
      ) : null}

      <BottomSheet
        visible={editTarget !== null}
        title="Eğitmen Profili"
        onClose={() => setEditTarget(null)}
        testID="instructor-edit-sheet"
      >
        <View style={styles.formStack}>
          <TextField label="Unvan" accessibilityLabel="Eğitmen unvanı" value={editTitle} onChangeText={setEditTitle} />
          <TextField label="Uzmanlık alanı" accessibilityLabel="Uzmanlık alanı" value={editExpertise} onChangeText={setEditExpertise} />
          <TextField label="Kısa biyografi" accessibilityLabel="Kısa biyografi" value={editBio} onChangeText={setEditBio} multiline />
          {saveInstructor.isError ? <Text variant="caption" tone="danger">{saveInstructor.error.safeMessage}</Text> : null}
          <Button
            label="Kaydet"
            variant="primary"
            size="lg"
            fullWidth
            loading={saveInstructor.isPending}
            onPress={() => saveInstructor.mutate()}
            testID="instructor-edit-save"
          />
        </View>
      </BottomSheet>

      <BottomSheet
        visible={assignTarget !== null}
        title="Eğitim Ata"
        onClose={() => setAssignTarget(null)}
        testID="instructor-assign-sheet"
      >
        <View style={styles.formStack}>
          <Text variant="body" tone="secondary">
            {assignTarget?.displayName ?? 'Eğitmen'} için yönetebileceği bir eğitim seçin.
          </Text>
          {managedCourses.isLoading ? <Skeleton height={64} /> : null}
          {managedCourses.error ? (
            <Text variant="caption" tone="danger">{managedCourses.error.safeMessage}</Text>
          ) : null}
          {(managedCourses.data ?? []).map((course: CourseSummary) => (
            <ListRow
              key={course.id}
              title={course.title}
              subtitle={`/${course.slug}`}
              onPress={() => assignCourse.mutate(course.id)}
            />
          ))}
          {assignCourse.isError ? <Text variant="caption" tone="danger">{assignCourse.error.safeMessage}</Text> : null}
        </View>
      </BottomSheet>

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
  inviteActions: { flexDirection: 'row', gap: SPACING.sm },
});
