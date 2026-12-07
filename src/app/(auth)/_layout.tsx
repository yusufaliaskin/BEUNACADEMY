import React from 'react';
import { Stack } from 'expo-router';
import { useTheme } from '@/providers/ThemeProvider';

export default function AuthRouteLayout() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.canvas },
      }}
    />
  );
}
