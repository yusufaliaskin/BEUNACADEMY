import React from 'react';
import { StyleSheet } from 'react-native';
import { Link, Stack } from 'expo-router';
import { TR_STRINGS } from '@/localization';
import { SPACING } from '@/design-system/tokens';
import { Button, EmptyState, Screen } from '@/design-system/primitives';

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: TR_STRINGS.shell.notFoundTitle }} />
      <Screen scroll maxWidth="auth" contentStyle={styles.container} testID="not-found-screen">
        <EmptyState
          icon="compass-outline"
          title={TR_STRINGS.shell.notFoundTitle}
          description={TR_STRINGS.shell.notFoundMessage}
        />
        <Link href="/" asChild>
          <Button label={TR_STRINGS.shell.backHome} variant="primary" size="md" />
        </Link>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.lg,
  },
});
