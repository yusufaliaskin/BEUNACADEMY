import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthGate } from '@/providers/AuthGateContext';
import { useTheme } from '@/providers/ThemeProvider';
import { Button, Card, Header, Icon, Screen, Text } from '@/design-system/primitives';
import { RADIUS, SPACING } from '@/design-system/tokens';

export default function SessionExpiredRoute() {
  const router = useRouter();
  const { enterGuestMode } = useAuthGate();
  const { colors } = useTheme();
  return (
    <Screen scroll maxWidth="auth" contentStyle={styles.container} testID="session-expired-screen">
      <Header title="Oturum Süresi Doldu" />
      <Card style={styles.card}>
        <View style={[styles.iconBadge, { backgroundColor: colors.warningSubtle }]}>
          <Icon name="lock-closed-outline" size={28} color={colors.warning} />
        </View>
        <Text variant="cardTitle" align="center">Güvenliğiniz için oturum kapandı</Text>
        <Text variant="body" tone="secondary" align="center">
          Oturumunuz sona erdiği için bazı işlemler tamamlanmamış olabilir. Yanıtlarınız ve ilerlemeniz
          hesabınıza bağlı olarak korunur; yeniden giriş yaptıktan sonra kaldığınız yerden devam edebilirsiniz.
        </Text>
        <Button
          label="Yeniden Giriş Yap"
          variant="primary"
          size="lg"
          fullWidth
          onPress={() => router.replace('/(auth)/login')}
          testID="session-expired-login"
        />
        <Button
          label="Misafir olarak devam et"
          variant="ghost"
          size="md"
          fullWidth
          onPress={() => {
            enterGuestMode();
            router.replace('/(tabs)/home');
          }}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { alignItems: 'center', gap: SPACING.md, paddingVertical: SPACING.xl },
  iconBadge: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
