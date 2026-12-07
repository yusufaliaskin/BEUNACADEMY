import React, { useContext } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useTheme } from '@/providers/ThemeProvider';
import { Icon, Text } from '@/design-system/primitives';
import { RADIUS, SPACING, getMinTouchTarget } from '@/design-system/tokens';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function ErrorFallback({
  message,
  onReset,
}: {
  readonly message: string;
  readonly onReset: () => void;
}) {
  const { colors } = useTheme();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const minTarget = getMinTouchTarget();

  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.container,
        {
          backgroundColor: colors.canvas,
          paddingTop: Math.max(SPACING.xxl, insets.top),
          paddingBottom: Math.max(SPACING.xxl, insets.bottom),
          paddingLeft: Math.max(SPACING.xxl, insets.left),
          paddingRight: Math.max(SPACING.xxl, insets.right),
        },
      ]}
    >
      <View style={styles.content}>
        <View style={[styles.iconBadge, { backgroundColor: colors.dangerSubtle }]}>
          <Icon name="alert-circle-outline" size={28} color={colors.danger} />
        </View>
        <Text variant="sectionTitle" align="center">
          Bir hata oluştu
        </Text>
        <Text variant="bodySmall" tone="secondary" align="center">
          {message}
        </Text>
        <Pressable
          onPress={onReset}
          accessibilityRole="button"
          accessibilityLabel="Tekrar dene"
          style={({ pressed }) => [
            styles.button,
            {
              minHeight: Math.max(44, minTarget),
              borderRadius: RADIUS.control,
              backgroundColor: colors.primaryAction.background,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <Text variant="button" style={{ color: colors.primaryAction.foreground }}>
            Tekrar Dene
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Top-level React error boundary for graceful recovery on unexpected render errors.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Beklenmeyen bir hata oluştu.',
    };
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return <ErrorFallback message={this.state.message} onReset={this.handleReset} />;
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    gap: SPACING.md,
  },
  iconBadge: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
  },
  button: {
    minWidth: 160,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    marginTop: SPACING.xs,
  },
});
