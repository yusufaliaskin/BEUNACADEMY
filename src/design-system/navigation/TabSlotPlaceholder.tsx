import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, Header, Screen, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { useTabBarInset } from './useTabBarInset';
import type { BeunTabName } from './tabsConfig';

export interface TabSlotPlaceholderProps {
  tabName: BeunTabName;
  title: string;
  subtitle: string;
  slotNote: string;
  headerRightSlot?: React.ReactNode;
  children?: React.ReactNode;
}

/**
 * Clean F2 shell placeholder for the 5 locked tabs.
 * Provides consistent tab-bar/safe-area scroll insets and F3/F5 mount slots without fake data.
 */
export function TabSlotPlaceholder({
  tabName,
  title,
  subtitle,
  slotNote,
  headerRightSlot,
  children,
}: TabSlotPlaceholderProps) {
  const { tabBarHeight, safeBottomInset } = useTabBarInset();

  return (
    <Screen
      scroll
      tabBarHeight={tabBarHeight}
      safeBottomInset={safeBottomInset}
      testID={`tab-screen-${tabName}`}
    >
      <Header title={title} subtitle={subtitle} rightSlot={headerRightSlot} />
      <View testID={`tab-slot-${tabName}`} style={styles.slot}>
        <Card style={styles.card}>
          <Text variant="cardTitle">{title}</Text>
          <Text variant="body" tone="secondary">
            {slotNote}
          </Text>
          {children}
        </Card>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  slot: {
    gap: SPACING.md,
  },
  card: {
    gap: SPACING.sm,
  },
});
