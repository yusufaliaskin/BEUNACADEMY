import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, StyleSheet, View } from 'react-native';
import { getLanguage, translateText } from '@/localization/languageStore';
import * as ImagePicker from 'expo-image-picker';
import { useNavigation, useRouter } from 'expo-router';
import type { UserId } from '@/contracts/models';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { sanitizeProfileUpdate } from '@/features/profile/domain/profileValidation';
import { useProfile, useRemoveAvatar, useUpdateProfile, useUploadAvatar } from '@/features/profile/hooks/useProfile';
import { UserAvatar } from './UserAvatar';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import {
  Button,
  Card,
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
  const { session } = useAuthGate();
  const accountId = props.accountId !== undefined ? props.accountId : session?.user.id ?? null;
  return <ProfileForm key={accountId ?? 'anonymous'} accountId={accountId} profileRepo={props.profileRepo} />;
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

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedVisible, setSavedVisible] = useState(false);
  const initializedRef = useRef(false);
  const dirtyRef = useRef(false);
  const initial = profileQuery.data;
  const dirty = Boolean(initial) && (
    displayName !== (initial?.displayName ?? '')
    || username !== (initial?.username ?? '')
    || bio !== (initial?.bio ?? '')
  );
  dirtyRef.current = dirty;

  const confirmDiscard = (onDiscard: () => void) => {
    const message = translateText('Değişiklikleriniz kaydedilmedi. Sayfadan ayrılmak istiyor musunuz?', getLanguage());
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(message)) onDiscard();
      return;
    }
    Alert.alert(
      translateText('Kaydedilmemiş değişiklikler', getLanguage()),
      message,
      [
        { text: translateText('Vazgeç', getLanguage()), style: 'cancel' },
        { text: translateText('Değişiklikleri At', getLanguage()), style: 'destructive', onPress: onDiscard },
      ],
    );
  };

  const handleBack = () => {
    if (!dirtyRef.current) {
      router.back();
      return;
    }
    confirmDiscard(() => {
      dirtyRef.current = false;
      router.back();
    });
  };

  useEffect(() => {
    const nav = navigation as unknown as {
      addListener(event: 'beforeRemove', callback: (event: { preventDefault(): void; data?: { action: never } }) => void): () => void;
    };
    const unsubscribe = nav.addListener('beforeRemove', (event) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      confirmDiscard(() => {
        dirtyRef.current = false;
        if (event.data?.action) navigation.dispatch(event.data.action);
      });
    });
    return unsubscribe;
  }, [navigation]);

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
    Alert.alert(translateText('Profil fotoğrafını kaldır', getLanguage()), translateText('Varsayılan avatara dönmek istiyor musunuz?', getLanguage()), [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Kaldır',
        style: 'destructive',
        onPress: () => {
          setAvatarError(null);
          removeAvatarMutation.mutate(undefined, {
            onSuccess: () => setSavedVisible(true),
            onError: (error) => setAvatarError(error.safeMessage || 'Fotoğraf kaldırılamadı.'),
          });
        },
      },
    ]);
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
      <Screen scroll contentStyle={styles.container} testID="edit-profile-screen">
        <Header title="Profili Düzenle" showBack onBack={handleBack} />

        {profileQuery.isLoading ? (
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
              <Text variant="caption" tone="danger">{avatarError}</Text>
            ) : null}
            <TextField
              label="Görünen Ad"
              accessibilityLabel="Görünen Ad"
              value={displayName}
              onChangeText={setDisplayName}
              autoComplete="name"
            />
            <TextField
              label="Kullanıcı Adı"
              accessibilityLabel="Kullanıcı Adı"
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TextField
              label="Biyografi"
              accessibilityLabel="Biyografi"
              value={bio}
              onChangeText={setBio}
              multiline
              numberOfLines={3}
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
  errorBox: {
    borderWidth: 1,
    padding: SPACING.md,
  },
});
