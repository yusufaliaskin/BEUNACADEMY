import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Tabs, usePathname, useRouter } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { useTheme } from '@/providers/ThemeProvider';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import {
  AdaptiveNavigationRail,
  BEUN_TABS,
  BeunTabBar,
  type BeunTabName,
} from '@/design-system/navigation';

function resolveActiveTabFromPathname(pathname: string): BeunTabName {
  const segment = pathname.split('/').filter(Boolean).pop();
  const match = BEUN_TABS.find((t) => t.name === segment);
  return match ? match.name : 'home';
}

export default function TabsLayout() {
  const { colors } = useTheme();
  const { isMediumOrLarger } = useWindowSizeClass();
  const pathname = usePathname();
  const router = useRouter();

  if (Platform.OS === 'ios') {
    return (
      <NativeTabs
        tintColor={colors.accent.primary}
        minimizeBehavior="onScrollDown"
        backBehavior="history"
      >
        {BEUN_TABS.map((tab) => (
          <NativeTabs.Trigger
            key={tab.name}
            name={tab.name}
            accessibilityLabel={tab.accessibilityLabel}
          >
            <NativeTabs.Trigger.Label>{tab.label}</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon
              sf={{ default: tab.sfSymbol.default, selected: tab.sfSymbol.selected }}
            />
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
    );
  }

  const activeTab = resolveActiveTabFromPathname(pathname);

  return (
    <View
      testID="adaptive-tabs-shell"
      style={[styles.adaptiveShell, { backgroundColor: colors.canvas }]}
    >
      {isMediumOrLarger ? (
        <AdaptiveNavigationRail
          activeTab={activeTab}
          onSelectTab={(tabName) => {
            router.replace(`/(tabs)/${tabName}`);
          }}
        />
      ) : null}
      <View style={styles.adaptiveContent}>
        <Tabs
          backBehavior="history"
          screenOptions={{
            headerShown: false,
            lazy: true,
            sceneStyle: { backgroundColor: colors.canvas },
          }}
          tabBar={isMediumOrLarger ? () => null : (props) => <BeunTabBar {...props} />}
        >
          {BEUN_TABS.map((tab) => (
            <Tabs.Screen
              key={tab.name}
              name={tab.name}
              options={{
                title: tab.label,
                tabBarAccessibilityLabel: tab.accessibilityLabel,
              }}
            />
          ))}
        </Tabs>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  adaptiveShell: {
    flex: 1,
    flexDirection: 'row',
  },
  adaptiveContent: {
    flex: 1,
  },
});
