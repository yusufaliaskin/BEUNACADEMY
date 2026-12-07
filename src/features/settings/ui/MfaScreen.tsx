import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SvgXml } from 'react-native-svg';
import { getSupabaseClient } from '@/services/supabase/client';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { BORDER_WIDTH, BRAND_COLORS, RADIUS, SPACING } from '@/design-system/tokens';
import { Badge, Button, Card, CodeInput, ErrorState, Header, SafeKeyboardContainer, Screen, Skeleton, Text } from '@/design-system/primitives';

interface TotpFactor {
  readonly id: string;
  readonly status: string;
  readonly friendlyName: string | null;
}

interface EnrollmentDraft {
  readonly factorId: string;
  readonly qrCode: string;
  readonly secret: string;
}

export function MfaScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { session } = useAuthGate();
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [loading, setLoading] = useState(Boolean(session));
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<EnrollmentDraft | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [factorToRemove, setFactorToRemove] = useState<TotpFactor | null>(null);
  const [removeCode, setRemoveCode] = useState('');

  const load = useCallback(async () => {
    const clientRes = getSupabaseClient();
    if (!clientRes.ok) {
      setError(clientRes.error.safeMessage);
      setLoading(false);
      return;
    }
    const { data, error: listError } = await clientRes.data.auth.mfa.listFactors();
    if (listError) setError('Doğrulama faktörleri yüklenemedi.');
    else {
      setFactors((data?.totp ?? []).map((factor) => ({
        id: factor.id, status: factor.status, friendlyName: factor.friendly_name ?? null,
      })));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!session) return;
    let active = true;
    void (async () => {
      const clientRes = getSupabaseClient();
      if (!clientRes.ok) return;
      const { data, error: listError } = await clientRes.data.auth.mfa.listFactors();
      if (!active) return;
      if (listError) setError('Doğrulama faktörleri yüklenemedi.');
      else {
        setFactors((data?.totp ?? []).map((factor) => ({
          id: factor.id, status: factor.status, friendlyName: factor.friendly_name ?? null,
        })));
      }
      setLoading(false);
    })();
    return () => { active = false; };
  }, [session]);

  const startEnrollment = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const clientRes = getSupabaseClient();
      if (!clientRes.ok) throw new Error(clientRes.error.safeMessage);
      const { data, error: enrollError } = await clientRes.data.auth.mfa.enroll({ factorType: 'totp' });
      if (enrollError || !data) throw new Error('MFA kurulumu başlatılamadı.');
      setDraft({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'MFA kurulumu başlatılamadı.');
    } finally {
      setBusy(false);
    }
  };

  const verifyEnrollment = async () => {
    if (!draft || code.trim().length < 6) return;
    setBusy(true);
    setError(null);
    try {
      const clientRes = getSupabaseClient();
      if (!clientRes.ok) throw new Error(clientRes.error.safeMessage);
      const challenge = await clientRes.data.auth.mfa.challenge({ factorId: draft.factorId });
      if (challenge.error || !challenge.data) throw new Error('Doğrulama başlatılamadı.');
      const verify = await clientRes.data.auth.mfa.verify({
        factorId: draft.factorId, challengeId: challenge.data.id, code: code.trim(),
      });
      if (verify.error) throw new Error('Kod doğrulanamadı.');
      setDraft(null);
      setCode('');
      setMessage('İki aşamalı doğrulama etkinleştirildi.');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Kod doğrulanamadı.');
    } finally {
      setBusy(false);
    }
  };

  const disableFactor = async () => {
    if (!factorToRemove || removeCode.trim().length < 6) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const clientRes = getSupabaseClient();
      if (!clientRes.ok) throw new Error(clientRes.error.safeMessage);
      const challenge = await clientRes.data.auth.mfa.challenge({ factorId: factorToRemove.id });
      if (challenge.error || !challenge.data) throw new Error('Doğrulama başlatılamadı.');
      const verify = await clientRes.data.auth.mfa.verify({
        factorId: factorToRemove.id,
        challengeId: challenge.data.id,
        code: removeCode.trim(),
      });
      if (verify.error) throw new Error('Kod doğrulanamadı.');
      const { error: unenrollError } = await clientRes.data.auth.mfa.unenroll({ factorId: factorToRemove.id });
      if (unenrollError) throw new Error('Faktör kaldırılamadı.');
      setFactorToRemove(null);
      setRemoveCode('');
      setMessage('İki aşamalı doğrulama kapatıldı.');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Faktör kaldırılamadı.');
    } finally {
      setBusy(false);
    }
  };

  const verified = factors.filter((factor) => factor.status === 'verified');

  return (
    <SafeKeyboardContainer>
      <Screen scroll contentStyle={styles.container} testID="mfa-screen">
        <Header title="İki Aşamalı Doğrulama" showBack onBack={() => router.back()} />
        {!session ? <ErrorState message="Oturum açmanız gerekiyor." /> : loading ? (
          <Card style={styles.card}><Skeleton height={64} /></Card>
        ) : (
          <>
            <Card style={styles.card}>
              <View style={styles.statusHeader}>
                <Text variant="cardTitle">Durum</Text>
                <Badge label={verified.length > 0 ? 'Etkin' : 'Kapalı'} tone={verified.length > 0 ? 'success' : 'neutral'} />
              </View>
              <Text variant="body" tone="secondary">
                Kimlik doğrulayıcı uygulamanızla (TOTP) girişte ikinci bir kod istenir.
              </Text>
              {verified.map((factor) => (
                <View
                  key={factor.id}
                  style={[
                    styles.factorRow,
                    { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle },
                  ]}
                >
                  <Text variant="label" style={styles.flex1}>{factor.friendlyName ?? 'Authenticator'}</Text>
                  <Button
                    label="Kaldır"
                    variant="danger"
                    size="sm"
                    loading={busy}
                    onPress={() => {
                      setError(null);
                      setMessage(null);
                      setRemoveCode('');
                      setFactorToRemove(factor);
                    }}
                  />
                </View>
              ))}
              {error ? <Text variant="caption" tone="danger" accessibilityRole="alert">{error}</Text> : null}
              {message ? <Text variant="caption" tone="success">{message}</Text> : null}
              {!draft && verified.length === 0 ? (
                <Button label="Kurulumu Başlat" variant="primary" size="lg" fullWidth loading={busy} onPress={() => void startEnrollment()} />
              ) : null}
            </Card>

            {factorToRemove ? (
              <Card style={styles.card}>
                <Text variant="cardTitle">Faktörü kaldır</Text>
                <Text variant="body" tone="secondary">
                  Kaldırmadan önce kimlik doğrulayıcı uygulamanızdaki 6 haneli kodu girin.
                </Text>
                <CodeInput
                  length={6}
                  label="Doğrulama kodu"
                  value={removeCode}
                  onChangeText={setRemoveCode}
                  reserveMessageSpace
                  testID="mfa-remove-code-input"
                />
                <View style={styles.actions}>
                  <Button
                    label="Vazgeç"
                    variant="secondary"
                    size="md"
                    disabled={busy}
                    onPress={() => { setFactorToRemove(null); setRemoveCode(''); }}
                  />
                  <Button
                    label="Faktörü Kaldır"
                    variant="danger"
                    size="md"
                    loading={busy}
                    disabled={busy || removeCode.trim().length < 6}
                    onPress={() => void disableFactor()}
                  />
                </View>
              </Card>
            ) : null}

            {draft ? (
              <Card style={styles.card}>
                <Text variant="cardTitle">Doğrulayıcıya ekle</Text>
                {draft.qrCode.trim().startsWith('<svg') ? (
                  <View style={styles.qrWrap}>
                    <View style={[styles.qrPlate, { backgroundColor: BRAND_COLORS.white.source, borderColor: colors.border.subtle }]}>
                      <SvgXml xml={draft.qrCode} width={180} height={180} />
                    </View>
                  </View>
                ) : null}
                <View style={[styles.secretBox, { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle }]}>
                  <Text variant="caption" tone="secondary">Gizli anahtar</Text>
                  <Text variant="label" selectable>{draft.secret}</Text>
                </View>
                <CodeInput
                  length={6}
                  label="6 haneli kod"
                  value={code}
                  onChangeText={setCode}
                  reserveMessageSpace
                  testID="mfa-enroll-code-input"
                />
                <Button
                  label="Doğrula ve Etkinleştir"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={busy}
                  disabled={busy || code.trim().length < 6}
                  onPress={() => void verifyEnrollment()}
                />
              </Card>
            ) : null}
          </>
        )}
      </Screen>
    </SafeKeyboardContainer>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
  statusHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  factorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.row,
    borderWidth: BORDER_WIDTH.thin,
  },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: SPACING.sm },
  flex1: { flex: 1 },
  qrWrap: { alignItems: 'center', paddingVertical: SPACING.sm },
  qrPlate: {
    padding: SPACING.md,
    borderRadius: RADIUS.row,
    borderWidth: BORDER_WIDTH.thin,
  },
  secretBox: {
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: BORDER_WIDTH.thin,
    gap: SPACING.xs,
  },
});
