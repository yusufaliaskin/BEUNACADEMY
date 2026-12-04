import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import type { AuthProviderId } from '@/contracts/models';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';
import { usePressMotion } from '@/design-system/motion';
import { Text } from '@/design-system/primitives';

const PROVIDER_LABELS: Record<AuthProviderId, string> = {
  google: 'Google',
  apple: 'Apple',
};

const PROVIDER_ACCESSIBILITY: Record<AuthProviderId, string> = {
  google: 'Google ile devam et',
  apple: 'Apple ile devam et',
};

const PROVIDER_ORDER: readonly AuthProviderId[] = ['google', 'apple'];

function GoogleMark() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" >
      <Path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <Path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <Path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <Path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </Svg>
  );
}

function AppleMark({ color }: { color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" >
      <Path
        fill={color}
        d="M16.365 1.43c0 1.14-.42 2.2-1.26 3.06-.85.87-1.86 1.37-3.02 1.28-.02-1.13.45-2.2 1.25-3.02.84-.87 1.98-1.44 3.03-1.32zM20.94 17.05c-.53 1.22-.78 1.77-1.46 2.85-.95 1.51-2.29 3.39-3.95 3.4-1.47.01-1.85-.96-3.85-.95-2 .01-2.42.97-3.89.96-1.66-.01-2.93-1.71-3.88-3.22-2.66-4.23-2.94-9.2-1.3-11.84 1.17-1.87 3.01-2.97 4.74-2.97 1.76 0 2.87.97 4.33.97 1.41 0 2.27-.97 4.31-.97 1.54 0 3.17.84 4.33 2.29-3.8 2.08-3.18 7.51.62 8.48z"
      />
    </Svg>
  );
}

interface SocialProviderButtonProps {
  provider: AuthProviderId;
  enabled: boolean;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
  testID?: string;
  markColor: string;
}

function SocialProviderButton({
  provider,
  enabled,
  loading,
  disabled,
  onPress,
  testID,
  markColor,
}: SocialProviderButtonProps) {
  const { colors } = useTheme();
  const press = usePressMotion({ disabled: disabled || !enabled });
  const isDisabled = disabled || !enabled || loading;
  const minTarget = getMinTouchTarget();
  const label = PROVIDER_LABELS[provider];
  const accessibilityLabel = enabled
    ? PROVIDER_ACCESSIBILITY[provider]
    : `${PROVIDER_ACCESSIBILITY[provider]}, şu anda kullanılamıyor`;

  return (
    <Animated.View style={[press.animatedStyle, styles.buttonWrap]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        disabled={isDisabled}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        testID={testID}
        style={[
          styles.button,
          styles.buttonCompact,
          {
            minHeight: Math.max(50, minTarget),
            backgroundColor: colors.surface,
            borderColor: enabled ? colors.border.strong : colors.border.subtle,
            opacity: enabled ? 1 : 0.55,
          },
        ]}
      >
        <View style={styles.iconSlot}>
          {loading ? (
            <ActivityIndicator size="small" color={colors.text.secondary} />
          ) : provider === 'google' ? (
            <GoogleMark />
          ) : (
            <AppleMark color={markColor} />
          )}
        </View>
        <Text variant="label" style={styles.label} numberOfLines={1}>
          {label}
        </Text>

      </Pressable>
    </Animated.View>
  );
}

export interface SocialAuthButtonsProps {
  /** `undefined` while provider settings load; an empty array means none are enabled. */
  readonly enabledProviders?: readonly AuthProviderId[];
  readonly pendingProvider: AuthProviderId | null;
  readonly disabled?: boolean;
  readonly onProviderPress: (provider: AuthProviderId) => void;
  readonly testIDPrefix?: string;
}

export function SocialAuthButtons({
  enabledProviders,
  pendingProvider,
  disabled = false,
  onProviderPress,
  testIDPrefix = 'social-provider',
}: SocialAuthButtonsProps) {
  const { colors } = useTheme();
  const isKnown = enabledProviders !== undefined;
  const allDisabled = isKnown && enabledProviders.length === 0;

  return (
    <View style={styles.group} testID={`${testIDPrefix}-group`}>
      <View style={styles.dividerRow}>
        <View style={[styles.dividerLine, { backgroundColor: colors.border.subtle }]} />
        <Text variant="caption" tone="secondary">
          veya
        </Text>
        <View style={[styles.dividerLine, { backgroundColor: colors.border.subtle }]} />
      </View>

      <View style={styles.providerRow}>
        {PROVIDER_ORDER.map((provider) => (
          <View key={provider} style={styles.providerCell}>
            <SocialProviderButton
              provider={provider}
              enabled={isKnown && enabledProviders.includes(provider)}
              loading={pendingProvider === provider}
              disabled={disabled || pendingProvider !== null || !isKnown}
              onPress={() => onProviderPress(provider)}
              testID={`${testIDPrefix}-${provider}`}
              markColor={colors.text.primary}
            />
          </View>
        ))}
      </View>

      {allDisabled ? (
        <Text variant="caption" tone="muted" align="center" style={styles.hint}>
          Sosyal giriş sağlayıcıları henüz etkinleştirilmedi.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: SPACING.sm,
  },
  providerRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  providerCell: {
    flex: 1,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginVertical: SPACING.xs,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  buttonWrap: {
    width: '100%',
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACING.lg,
    gap: SPACING.sm,
  },
  buttonCompact: {
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
    gap: SPACING.xs,
  },
  iconSlot: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flexShrink: 1,
  },
  hint: {
    marginTop: SPACING.xs,
  },
});
