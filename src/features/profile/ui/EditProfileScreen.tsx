import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import * as ImagePicker from 'expo-image-picker';
import { useNavigation, useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import type { UserId } from '@/contracts/models';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { sanitizeProfileUpdate } from '@/features/profile/domain/profileValidation';
import { useProfile, useRemoveAvatar, useUpdateProfile, useUploadAvatar } from '@/features/profile/hooks/useProfile';
import { UserAvatar } from './UserAvatar';
import { usePersonalAccountScope } from '@/features/learning/hooks/useAccountQueryScope';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { useContentRevealMotion } from '@/design-system/motion';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Header,
  SafeKeyboardContainer,
  Screen,
  Skeleton,
  Snackbar,
  Text,
  TextField,
} from '@/design-system/primitives';

export interface EditProfileScreenProps {
  readonly profileRepo?: SupabaseProfileRepository;
  readonly accountId?: UserId | null;
}

export function EditProfileScreen(props: EditProfileScreenProps) {
  const { accountId, canAccessPersonalData } = usePersonalAccountScope(props.accountId);
  const scopedId = canAccessPersonalData ? accountId : null;
  if (!canAccessPersonalData || !scopedId) {
    return <GuestEditProfileView />;
  }
  return <ProfileForm key={scopedId} accountId={scopedId} profileRepo={props.profileRepo} />;
}

function GuestEditProfileView() {
  const router = useRouter();
  return (
    <Screen scroll contentStyle={styles.container} testID="edit-profile-guest-state">
      <Header title="Profili Düzenle" showBack onBack={() => safeBack(router, '/profile')} />
      <EmptyState
        title="Giriş gerekli"
        description="Bu içeriği açmak, kursa katılmak ve ilerlemenizi kaydetmek için Beün Academy hesabınızla giriş yapın."
        icon="person-outline"
        actionLabel="Giriş Yap"
        onAction={() => router.push('/(auth)/login')}
      />
    </Screen>
  );
}

function ProfileForm({ profileRepo, accountId = null }: EditProfileScreenProps) {
  const router = useRouter();
  const navigation = useNavigation();
  const { colors } = useTheme();

  const appServices = useOptionalAppServices();
  const repo = useMemo(
    () => profileRepo ?? appServices?.profile ?? new SupabaseProfileRepository(),
    [profileRepo, appServices],
  );
  const profileQuery = useProfile(repo, accountId);
  const updateMutation = useUpdateProfile(repo, accountId);
  const uploadAvatarMutation = useUploadAvatar(repo, accountId);
  const removeAvatarMutation = useRemoveAvatar(repo, accountId);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [removeAvatarDialogVisible, setRemoveAvatarDialogVisible] = useState(false);
  const discardActionRef = useRef<(() => void) | null>(null);
  const [discardDialogVisible, setDiscardDialogVisible] = useState(false);

  const showProfileSkeleton = useDelayedLoading(profileQuery.isLoading);
  const contentReveal = useContentRevealMotion({ active: !showProfileSkeleton && !profileQuery.isError });

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedVisible, setSavedVisible] = useState(false);
  const initializedRef = useRef(false);
  const initial = profileQuery.data;
  const dirty = Boolean(initial) && (
    displayName !== (initial?.displayName ?? '')
    || username !== (initial?.username ?? '')
    || bio !== (initial?.bio ?? '')
  );

  const confirmDiscard = (onDiscard: () => void) => {
    discardActionRef.current = onDiscard;
    setDiscardDialogVisible(true);
  };

  const handleConfirmDiscard = () => {
    const action = discardActionRef.current;
    discardActionRef.current = null;
    setDiscardDialogVisible(false);
    action?.();
  };

  const handleCancelDiscard = () => {
    discardActionRef.current = null;
    setDiscardDialogVisible(false);
  };

  const handleBack = () => {
    if (!dirty) {
      safeBack(router, '/profile');
      return;
    }
    confirmDiscard(() => safeBack(router, '/profile'));
  };

  useEffect(() => {
    const nav = navigation as unknown as {
      addListener(event: 'beforeRemove', callback: (event: { preventDefault(): void; data?: { action: never } }) => void): () => void;
    };
    const unsubscribe = nav.addListener('beforeRemove', (event) => {
      if (!dirty) return;
      event.preventDefault();
      confirmDiscard(() => {
        if (event.data?.action) navigation.dispatch(event.data.action);
      });
    });
    return unsubscribe;
  }, [navigation, dirty]);

  useEffect(() => {
    if (profileQuery.data && !initializedRef.current) {
      initializedRef.current = true;
      setDisplayName(profileQuery.data.displayName ?? '');
      setUsername(profileQuery.data.username ?? '');
      setBio(profileQuery.data.bio ?? '');
    }
  }, [profileQuery.data]);

  const handlePickAvatar = async () => {
    if (uploadAvatarMutation.isPending) return;
    setAvatarError(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setAvatarError('Profil fotoğrafı seçmek için galeri erişim izni gerekiyor.');
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    const mimeType = asset.mimeType ?? 'image/jpeg';
    setAvatarPreview(asset.uri);
    try {
      await uploadAvatarMutation.mutateAsync({ uri: asset.uri, mimeType });
      setAvatarPreview(null);
      setSavedVisible(true);
    } catch (error) {
      setAvatarPreview(null);
      setAvatarError(error && typeof error === 'object' && 'safeMessage' in error
        ? String((error as { safeMessage: string }).safeMessage)
        : 'Profil fotoğrafı yüklenemedi.');
    }
  };

  const handleRemoveAvatar = () => {
    setRemoveAvatarDialogVisible(true);
  };

  const confirmRemoveAvatar = () => {
    setRemoveAvatarDialogVisible(false);
    setAvatarError(null);
    removeAvatarMutation.mutate(undefined, {
      onSuccess: () => setSavedVisible(true),
      onError: (error) => setAvatarError(error.safeMessage || 'Fotoğraf kaldırılamadı.'),
    });
  };

  const handleSave = async () => {
    if (updateMutation.isPending) return;
    setErrorMsg(null);
    setSavedVisible(false);

    const validated = sanitizeProfileUpdate({
      displayName,
      username: username.trim() ? username.trim() : null,
      bio: bio.trim() ? bio.trim() : null,
    });

    if (!validated.ok) {
      setErrorMsg(validated.error.safeMessage);
      return;
    }

    try {
      await updateMutation.mutateAsync(validated.data);
      setSavedVisible(true);
    } catch (error) {
      const safeMessage =
        error && typeof error === 'object' && 'safeMessage' in error
          ? String((error as { safeMessage: string }).safeMessage)
          : 'Profil güncellenemedi.';
      setErrorMsg(safeMessage);
    }
  };

  return (
    <SafeKeyboardContainer>
      <Screen scroll maxWidth="auth" contentStyle={styles.container} testID="edit-profile-screen">
        <Header title="Profili Düzenle" showBack onBack={handleBack} />
        <Animated.View style={contentReveal.animatedStyle}>

        {showProfileSkeleton ? (
          <Card style={styles.card}>
            <Skeleton height={44} />
            <Skeleton height={44} />
            <Skeleton height={88} />
          </Card>
        ) : profileQuery.isError ? (
          <ErrorState
            message={profileQuery.error.safeMessage}
            onRetry={() => void profileQuery.refetch()}
          />
        ) : (
          <Card style={styles.card}>
            <View style={styles.avatarRow}>
              <UserAvatar
                accountId={accountId}
                profileRepo={repo}
                size={88}
                uriOverride={avatarPreview}
                testID="edit-profile-avatar"
              />
              <View style={styles.avatarActions}>
                <Button
                  label="Fotoğraf Seç"
                  variant="secondary"
                  size="md"
                  loading={uploadAvatarMutation.isPending}
                  disabled={uploadAvatarMutation.isPending || removeAvatarMutation.isPending}
                  onPress={() => void handlePickAvatar()}
                  testID="edit-profile-pick-avatar"
                />
                {profileQuery.data?.avatarUrl || avatarPreview ? (
                  <Button
                    label="Kaldır"
                    variant="ghost"
                    size="md"
                    disabled={uploadAvatarMutation.isPending || removeAvatarMutation.isPending}
                    onPress={handleRemoveAvatar}
                    testID="edit-profile-remove-avatar"
                  />
                ) : null}
                {uploadAvatarMutation.isPending ? (
                  <View style={styles.avatarStatus}>
                    <ActivityIndicator size="small" color={colors.text.secondary} />
                    <Text variant="caption" tone="secondary">Yükleniyor…</Text>
                  </View>
                ) : null}
              </View>
            </View>
            {avatarError ? (
              <Text variant="bodySmall" tone="danger" accessibilityRole="alert">{avatarError}</Text>
            ) : null}
            <TextField
              label="Görünen Ad"
              accessibilityLabel="Görünen Ad"
              placeholder="Adınız ve soyadınız"
              value={displayName}
              onChangeText={setDisplayName}
              autoComplete="name"
              reserveMessageSpace
            />
            <TextField
              label="Kullanıcı Adı"
              accessibilityLabel="Kullanıcı Adı"
              placeholder="kullaniciadi"
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              autoCorrect={false}
              reserveMessageSpace
            />
            <TextField
              label="Biyografi"
              accessibilityLabel="Biyografi"
              placeholder="Kendinizden kısaca bahsedin"
              value={bio}
              onChangeText={setBio}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              inputWrapperStyle={styles.bioInputWrapper}
              reserveMessageSpace
            />

            {errorMsg ? (
              <View
                accessibilityRole="alert"
                style={[
                  styles.errorBox,
                  {
                    backgroundColor: colors.dangerSubtle,
                    borderColor: colors.danger,
                    borderRadius: RADIUS.md,
                  },
                ]}
              >
                <Text variant="caption" tone="danger">
                  {errorMsg}
                </Text>
              </View>
            ) : null}

            <Button
              label="Kaydet"
              variant="primary"
              size="lg"
              fullWidth
              loading={updateMutation.isPending}
              disabled={updateMutation.isPending}
              onPress={() => void handleSave()}
            />
          </Card>
        )}

        <Snackbar visible={savedVisible} message="Profil kaydedildi." tone="success" />
        <Dialog
          visible={removeAvatarDialogVisible}
          title="Profil fotoğrafını kaldır"
          message="Varsayılan avatara dönmek istiyor musunuz?"
          confirmLabel="Kaldır"
          cancelLabel="Vazgeç"
          destructive
          onConfirm={confirmRemoveAvatar}
          onCancel={() => setRemoveAvatarDialogVisible(false)}
          testID="edit-profile-remove-avatar-dialog"
        />
        <Dialog
          visible={discardDialogVisible}
          title="Kaydedilmemiş değişiklikler"
          message="Değişiklikleriniz kaydedilmedi. Sayfadan ayrılmak istiyor musunuz?"
          confirmLabel="Değişiklikleri At"
          cancelLabel="Vazgeç"
          destructive
          onConfirm={handleConfirmDiscard}
          onCancel={handleCancelDiscard}
          testID="edit-profile-discard-dialog"
        />
        </Animated.View>
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.lg,
  },
  card: {
    gap: SPACING.md,
  },
  avatarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.lg,
  },
  avatarActions: {
    flex: 1,
    gap: SPACING.xs,
  },
  avatarStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  bioInputWrapper: {
    minHeight: 104,
    alignItems: 'flex-start',
    paddingVertical: SPACING.md,
  },
  errorBox: {
    borderWidth: BORDER_WIDTH.thin,
    padding: SPACING.md,
  },
});
