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
  google: 'Google ile devam et',
  apple: 'Apple ile devam et',
  github: 'GitHub ile devam et',
};

const PROVIDER_ORDER: readonly AuthProviderId[] = ['google', 'apple', 'github'];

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

function GitHubMark({ color }: { color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" >
      <Path
        fill={color}
        d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56v-2.17c-3.2.7-3.87-1.36-3.87-1.36-.53-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.47.11-3.06 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.77.11 3.06.74.81 1.19 1.84 1.19 3.1 0 4.43-2.69 5.41-5.25 5.69.41.36.78 1.07.78 2.16v3.2c0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"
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
  const accessibilityLabel = enabled ? label : `${label}, şu anda kullanılamıyor`;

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
          {
            minHeight: Math.max(52, minTarget),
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
          ) : provider === 'apple' ? (
            <AppleMark color={markColor} />
          ) : (
            <GitHubMark color={markColor} />
          )}
        </View>
        <Text variant="label" style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        {!enabled ? (
          <Text variant="caption" tone="muted" style={styles.unavailable}>
            Kullanılamıyor
          </Text>
        ) : (
          <View style={styles.unavailableSpacer} />
        )}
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

      {PROVIDER_ORDER.map((provider) => (
        <SocialProviderButton
          key={provider}
          provider={provider}
          enabled={isKnown && enabledProviders.includes(provider)}
          loading={pendingProvider === provider}
          disabled={disabled || pendingProvider !== null || !isKnown}
          onPress={() => onProviderPress(provider)}
          testID={`${testIDPrefix}-${provider}`}
          markColor={colors.text.primary}
        />
      ))}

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
  iconSlot: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flex: 1,
  },
  unavailable: {
    flexShrink: 0,
  },
  unavailableSpacer: {
    width: 1,
  },
  hint: {
    marginTop: SPACING.xs,
  },
});
