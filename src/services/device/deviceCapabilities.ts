import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

export function hasHaptics(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return requireOptionalNativeModule('ExpoHaptics') !== null;
  } catch {
    return false;
  }
}

export function hasBiometrics(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return requireOptionalNativeModule('ExpoLocalAuthentication') !== null;
  } catch {
    return false;
  }
}

export async function triggerLightHaptic(): Promise<void> {
  if (!hasHaptics()) return;
  try {
    const Haptics = await import('expo-haptics');
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {
    // Haptics are best-effort.
  }
}

export async function authenticateWithBiometrics(reason: string): Promise<boolean> {
  if (!hasBiometrics()) return false;
  try {
    const LocalAuthentication = await import('expo-local-authentication');
    const hardware = await LocalAuthentication.hasHardwareAsync();
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    if (!hardware || !enrolled) return false;
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: 'Vazgeç',
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  }
}
