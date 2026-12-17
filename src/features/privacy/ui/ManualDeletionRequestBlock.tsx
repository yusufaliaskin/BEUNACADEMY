import React, { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { env } from '@/config/env';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { Badge, Button, Card, Text } from '@/design-system/primitives';

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ManualDeletionRequestBlockProps {
  readonly testID?: string;
  readonly variant?: 'card' | 'inline';
}

/**
 * Manual erasure channel (GDPR art. 17 / KVKK).
 *
 * The in-app deletion request can be closed by the server-side guard and the
 * Edge migration, so the data subject keeps a second way to ask for erasure.
 * The address comes from configuration and may be empty: an unpublished or
 * malformed value renders the draft state, never a dead link, and nothing is
 * invented on the client's behalf.
 */
export function ManualDeletionRequestBlock({
  testID = 'manual-deletion-channel',
  variant = 'card',
}: ManualDeletionRequestBlockProps) {
  const { colors } = useTheme();
  const [error, setError] = useState<string | null>(null);

  const configured = env.manualDeletionRequestEmail?.trim() ?? '';
  const channel = EMAIL_SHAPE.test(configured) ? configured : null;

  const openChannel = () => {
    if (!channel) return;
    setError(null);
    void Linking.openURL(`mailto:${channel}`).catch(() => {
      setError('Destek kanalı açılamadı. Lütfen daha sonra tekrar deneyin.');
    });
  };

  const body = (
    <>
      <View style={styles.headerRow}>
        <Text variant="cardTitle" style={styles.flex1}>
          Hesap silme talebinizi elle iletmek
        </Text>
        <Badge label="Taslak — kurumsal onay bekliyor" tone="warning" testID={`${testID}-draft`} />
      </View>
      <Text variant="body" tone="secondary">
        Uygulama içindeki silme talebi kullanılamıyorsa veri silme talebinizi bu kanaldan iletebilirsiniz.
      </Text>
      {channel ? (
        <>
          <Text variant="body" tone="primary" testID={`${testID}-address`}>
            {channel}
          </Text>
          <Button
            label="Destek ekibine yaz"
            variant="secondary"
            size="md"
            fullWidth={variant === 'card'}
            leadingIcon="mail-outline"
            onPress={openChannel}
            testID={`${testID}-action`}
          />
        </>
      ) : (
        <Text variant="caption" tone="secondary" testID={`${testID}-pending`}>
          Destek kanalı henüz yayınlanmadı. Kurumsal onay sonrası adres burada görünecek.
        </Text>
      )}
      {error ? (
        <Text variant="caption" tone="danger" accessibilityRole="alert" testID={`${testID}-error`}>
          {error}
        </Text>
      ) : null}
    </>
  );

  if (variant === 'inline') {
    return (
      <View
        testID={testID}
        style={[
          styles.inline,
          { backgroundColor: colors.surfaceMuted, borderColor: colors.border.subtle },
        ]}
      >
        {body}
      </View>
    );
  }

  return (
    <Card testID={testID} style={styles.card}>
      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: SPACING.sm,
  },
  inline: {
    gap: SPACING.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  flex1: {
    flex: 1,
    minWidth: 0,
  },
});
