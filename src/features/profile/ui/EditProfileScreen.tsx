import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { UserId } from '@/contracts/models';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { sanitizeProfileUpdate } from '@/features/profile/domain/profileValidation';
import { useProfile, useUpdateProfile } from '@/features/profile/hooks/useProfile';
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

export function EditProfileScreen({
  profileRepo,
  accountId: accountIdProp,
}: EditProfileScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const { session, setSessionState } = useAuthGate();
  const accountId = accountIdProp !== undefined ? accountIdProp : (session?.user.id ?? null);

  const appServices = useOptionalAppServices();
  const isLocalMode = Boolean(appServices?.publicCatalog);
  const repo = useMemo(
    () => profileRepo ?? appServices?.profile ?? new SupabaseProfileRepository(),
    [profileRepo, appServices],
  );
  const profileQuery = useProfile(repo, accountId);
  const updateMutation = useUpdateProfile(repo, accountId);

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedVisible, setSavedVisible] = useState(false);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (profileQuery.data && !initializedRef.current) {
      initializedRef.current = true;
      setDisplayName(profileQuery.data.displayName ?? '');
      setUsername(profileQuery.data.username ?? '');
      setBio(profileQuery.data.bio ?? '');
    }
  }, [profileQuery.data]);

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
      const updated = await updateMutation.mutateAsync(validated.data);
      if (session) {
        setSessionState({
          status: 'authenticated',
          session: { ...session, displayName: updated.displayName ?? displayName.trim() },
        });
      }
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
        <Header title="Profili Düzenle" showBack onBack={() => router.back()} />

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
            <TextField
              label="Görünen Ad"
              accessibilityLabel="Görünen Ad"
              value={displayName}
              onChangeText={setDisplayName}
              autoComplete="name"
            />
            {isLocalMode ? (
              <Text variant="caption" tone="secondary">
                Yerel profilde görünen adınız saklanır; kullanıcı adı ve biyografi bu sürümde kullanılmaz.
              </Text>
            ) : (
              <>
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
              </>
            )}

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
  errorBox: {
    borderWidth: 1,
    padding: SPACING.md,
  },
});
