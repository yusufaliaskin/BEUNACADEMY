import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type TextInputInstance } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { SupabaseProfileRepository } from '@/features/profile/data/supabaseProfileRepository';
import { useProfile, useUpdateProfile } from '@/features/profile/hooks/useProfile';
import { validatePersonName, deriveDisplayName } from '@/features/auth/domain/accountValidation';
import { resolveWorkspaceRoute } from '@/features/auth/domain/permissions';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useOptionalAppServices } from '@/providers/AppServicesProvider';
import { Button, Header, Screen, Text, TextField } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

export interface CompleteProfileScreenProps {
  readonly repo?: SupabaseProfileRepository;
}

export function CompleteProfileScreen({ repo }: CompleteProfileScreenProps) {
  const lastNameRef = useRef<TextInputInstance>(null);
  const router = useRouter();
  const { session } = useAuthGate();
  const appServices = useOptionalAppServices();
  const accountId = session?.user.id ?? null;
  const resolvedRepo = useMemo(() => repo ?? appServices?.profile ?? new SupabaseProfileRepository(), [repo, appServices]);
  const profileQuery = useProfile(resolvedRepo, accountId);
  const updateProfile = useUpdateProfile(resolvedRepo, accountId);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [errors, setErrors] = useState<{ firstName?: string; lastName?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);

  const finish = () => {
    const role = profileQuery.data?.role;
    router.replace(resolveWorkspaceRoute(role) as Href);
  };

  const handleSave = () => {
    setFormError(null);
    const name = validatePersonName({ firstName, lastName });
    setErrors(name.errors);
    if (!name.ok) return;
    const currentDisplay = profileQuery.data?.displayName?.trim() ?? '';
    updateProfile.mutate(
      {
        firstName: name.firstName,
        lastName: name.lastName,
        ...(currentDisplay ? {} : { displayName: deriveDisplayName(name.firstName, name.lastName) }),
      },
      {
        onSuccess: finish,
        onError: (error) => setFormError(error.safeMessage),
      },
    );
  };

  return (
    <Screen scroll maxWidth="auth" testID="complete-profile-screen">
      <Header title="Profilini Tamamla" subtitle="Ad ve soyad bilgisi hesabına bağlıdır." showBack onBack={() => safeBack(router, '/')} />
      <View style={styles.body}>
        <Text variant="body" tone="secondary">
          Öğrenme geçmişin korunur. Ad ve soyadını ayrı alanlara girerek devam edebilirsin.
        </Text>
        <TextField
          label="Ad"
          accessibilityLabel="Ad"
          placeholder="Adınız"
          value={firstName}
          onChangeText={(value) => {
            setFirstName(value);
            setErrors((prev) => ({ ...prev, firstName: undefined }));
          }}
          error={errors.firstName}
          autoComplete="given-name"
          textContentType="givenName"
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() => lastNameRef.current?.focus()}
        />
        <TextField
          inputRef={lastNameRef}
          label="Soyad"
          accessibilityLabel="Soyad"
          placeholder="Soyadınız"
          value={lastName}
          onChangeText={(value) => {
            setLastName(value);
            setErrors((prev) => ({ ...prev, lastName: undefined }));
          }}
          error={errors.lastName}
          autoComplete="family-name"
          textContentType="familyName"
          returnKeyType="done"
          onSubmitEditing={handleSave}
        />
        {formError ? <Text variant="caption" tone="danger">{formError}</Text> : null}
        <Button
          label="Kaydet ve Devam Et"
          variant="primary"
          size="lg"
          fullWidth
          loading={updateProfile.isPending}
          disabled={updateProfile.isPending || !firstName.trim() || !lastName.trim()}
          onPress={handleSave}
          testID="complete-profile-save"
        />
        <Button label="Şimdi değil" variant="ghost" size="md" fullWidth onPress={finish} testID="complete-profile-skip" />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { gap: SPACING.lg, paddingVertical: SPACING.lg },
});
