import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/providers/ThemeProvider';
import { RADIUS, SPACING } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import {
  BackButton,
  BrandLogo,
  SafeKeyboardContainer,
  Screen,
  Text,
} from '@/design-system/primitives';

export interface AuthLayoutProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly children: React.ReactNode;
  readonly footer?: React.ReactNode;
  readonly showBack?: boolean;
  readonly onBack?: () => void;
  readonly logoSize?: number;
  readonly compact?: boolean;
  readonly logoTestID?: string;
  readonly backTestID?: string;
  readonly testID: string;
}

/**
 * Shared authentication scaffold: logo, single title, compact form width, safe
 * keyboard handling and one footer slot for cross-links. Login, Register,
 * Forgot/Reset Password and Email Verification all resolve through this layout
 * so the auth family cannot drift into separate visual systems.
 */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  showBack = false,
  onBack,
  logoSize = 48,
  compact = false,
  logoTestID,
  backTestID,
  testID,
}: AuthLayoutProps) {
  const { isMediumOrLarger } = useWindowSizeClass();
  return (
    <SafeKeyboardContainer>
      <Screen
        scroll
        edges={['top', 'right', 'bottom', 'left']}
        maxWidth="auth"
        contentStyle={[styles.container, compact && styles.compactContainer, isMediumOrLarger && styles.containerCentered]}
        testID={testID}
      >
        <View style={styles.header}>
          {showBack ? (
            <View style={styles.backOverlay}>
              <BackButton onPress={onBack} testID={backTestID} />
            </View>
          ) : null}
          <BrandLogo size={compact ? Math.min(logoSize, 36) : logoSize} testID={logoTestID} />
          <Text variant="pageTitle" accessibilityRole="header" align="center">
            {title}
          </Text>
          {subtitle ? (
            <Text variant="body" tone="secondary" align="center">
              {subtitle}
            </Text>
          ) : null}
        </View>

        <View style={styles.form}>{children}</View>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </Screen>
    </SafeKeyboardContainer>
  );
}

export interface AuthNoticeProps {
  readonly tone?: 'danger' | 'success';
  readonly message: string;
  readonly testID?: string;
}

/** Compact inline form notice shared by every auth screen. */
export function AuthNotice({ tone = 'danger', message, testID }: AuthNoticeProps) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={testID}
      style={[
        styles.notice,
        {
          backgroundColor: tone === 'danger' ? colors.dangerSubtle : colors.successSubtle,
          borderColor: tone === 'danger' ? colors.danger : colors.success,
        },
      ]}
    >
      <Text variant="bodySmall" tone={tone}>
        {message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingTop: SPACING.xxl,
    paddingBottom: SPACING.xxxl,
    gap: SPACING.xl,
  },
  containerCentered: {
    justifyContent: 'center',
  },
  compactContainer: {
    paddingTop: SPACING.md,
    gap: SPACING.lg,
  },
  backOverlay: {
    position: 'absolute',
    start: 0,
    top: 0,
    zIndex: 1,
  },
  header: {
    alignItems: 'center',
    gap: SPACING.sm,
  },
  form: {
    gap: SPACING.md,
  },
  footer: {
    alignItems: 'center',
    gap: SPACING.xs,
  },
  notice: {
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
});
