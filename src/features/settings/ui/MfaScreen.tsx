import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { SvgXml } from 'react-native-svg';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { BORDER_WIDTH, BRAND_COLORS, RADIUS, SPACING } from '@/design-system/tokens';
import { Badge, Button, Card, CodeInput, ErrorState, Header, SafeKeyboardContainer, Screen, Skeleton, Text } from '@/design-system/primitives';
import { useMfaRepository } from '../hooks/useMfaRepository';
import type { MfaEnrollment, MfaFactor } from '../data/mfaRepository';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';

export function MfaScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { session } = useAuthGate();
  const repo = useMfaRepository();
  const [factors, setFactors] = useState<MfaFactor[]>([]);
  const [loading, setLoading] = useState(Boolean(session));
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [factorToRemove, setFactorToRemove] = useState<MfaFactor | null>(null);
  const [removeCode, setRemoveCode] = useState('');
  const showSkeleton = useDelayedLoading(loading);

  const load = useCallback(async () => {
    try {
      const list = await repo.listFactors();
      setFactors([...list]);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Doğrulama faktörleri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [repo]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    void (async () => {
      try {
        const list = await repo.listFactors();
        if (active) setFactors([...list]);
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : 'Doğrulama faktörleri yüklenemedi.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [session, repo]);

  const startEnrollment = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setDraft(await repo.enrollTotp());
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
      await repo.verifyTotp(draft.factorId, code);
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
      await repo.verifyTotp(factorToRemove.id, removeCode);
      await repo.unenrollTotp(factorToRemove.id);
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
      <Screen scroll maxWidth="auth" contentStyle={styles.container} testID="mfa-screen">
        <Header title="İki Aşamalı Doğrulama" showBack onBack={() => safeBack(router, '/settings/security')} />
        {!session ? <ErrorState message="Oturum açmanız gerekiyor." /> : showSkeleton ? (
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
    flexWrap: 'wrap',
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
