import React from 'react';
import { StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, Header, Icon, Screen, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';

export default function SessionExpiredRoute() {
  const router = useRouter();
  return (
    <Screen scroll contentStyle={styles.container} testID="session-expired-screen">
      <Header title="Oturum Süresi Doldu" />
      <Card style={styles.card}>
        <Icon name="lock-closed-outline" size={32} tone="warning" />
        <Text variant="cardTitle">Güvenliğiniz için oturum kapandı</Text>
        <Text variant="body" tone="secondary">
          Oturumunuz sona erdiği için bazı işlemler tamamlanmamış olabilir. Yanıtlarınız ve ilerlemeniz
          hesabınıza bağlı olarak korunur; yeniden giriş yaptıktan sonra kaldığınız yerden devam edebilirsiniz.
        </Text>
        <Button label="Yeniden Giriş Yap" variant="primary" size="lg" fullWidth onPress={() => router.replace('/(auth)/login')} testID="session-expired-login" />
        <Button label="Misafir olarak devam et" variant="ghost" size="md" fullWidth onPress={() => router.replace('/(tabs)/home')} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: SPACING.lg },
  card: { gap: SPACING.md },
});
