import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { VerifyEmailScreen } from '@/features/auth/ui/VerifyEmailScreen';

export default function VerifyEmailRoute() {
  const { email } = useLocalSearchParams<{ email?: string | string[] }>();
  const value = Array.isArray(email) ? (email[0] ?? '') : (email ?? '');
  return <VerifyEmailScreen email={value} />;
}
