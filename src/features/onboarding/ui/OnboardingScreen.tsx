import React, { useCallback, useRef, useState } from 'react';
import {
  Pressable,
  Platform,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { markOnboardingCompleted } from '@/features/onboarding/onboardingStorage';
import { OnboardingIllustration, type OnboardingMotif } from '@/features/onboarding/ui/OnboardingIllustration';
import { useTheme } from '@/providers/ThemeProvider';
import { TR_STRINGS } from '@/localization';
import { translateText, useLanguage } from '@/localization/languageStore';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useMotionConfig } from '@/design-system/motion/useMotionConfig';
import { getHorizontalPadding, getMinTouchTarget, SPACING } from '@/design-system/tokens';
import { BrandLogo, Button, Card, Screen, Text } from '@/design-system/primitives';

interface OnboardingStep {
  readonly title: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly motif: OnboardingMotif;
}

/**
 * The step card fills the flexible pager area so the dots and CTAs stay docked at the
 * bottom without a mid-page void on tall viewports (844/1024). Growth stops at a 4:5
 * portrait cap so the card never turns into a mostly empty panel; the leftover air is
 * split evenly by the pager's centering. Below the cap's useful width, and at large text
 * scales, the card is content-driven so nothing can be clipped.
 */
const STEP_CARD_MIN_HEIGHT = 380;
const STEP_CARD_MAX_ASPECT = 1.25;

const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  {
    title: 'BEUN Öğrenme Alanı',
    shortLabel: 'Keşfet',
    description: 'Ders materyallerine, yazılı içeriklere ve modüllere tek yerden erişin.',
    motif: 'discover',
  },
  {
    title: 'Kendi Temponuzda',
    shortLabel: 'İlerle',
    description: 'Müfredatı inceleyin, dersleri sırayla tamamlayın; kaldığınız yerden devam edin.',
    motif: 'progress',
  },
  {
    title: 'Doğrulanmış İlerleme',
    shortLabel: 'Doğrula',
    description: 'Ders tamamlamalarınız ve sınav sonuçlarınız kaydedilir; önizlemeler herkese açıktır.',
    motif: 'verify',
  },
];

function AnimatedStep({
  step,
  index,
  width,
  scrollX,
  reduceMotion,
  maxCardHeight,
  compact,
}: {
  readonly step: OnboardingStep;
  readonly index: number;
  readonly width: number;
  readonly scrollX: SharedValue<number>;
  readonly reduceMotion: boolean;
  readonly maxCardHeight?: number;
  readonly compact: boolean;
}) {
  const animatedStyle = useAnimatedStyle(() => {
    const input = [(index - 1) * width, index * width, (index + 1) * width];
    return {
      opacity: interpolate(scrollX.value, input, [0.35, 1, 0.35], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(scrollX.value, input, [0.94, 1, 0.94], Extrapolation.CLAMP) }],
    };
  });
  return (
    <Animated.View
      style={[{ width }, styles.stepSlide, reduceMotion ? undefined : animatedStyle]}
      testID={`onboarding-card-${step.shortLabel}`}
    >
      <Card style={[styles.stepCard, compact && styles.compactCard, maxCardHeight ? { maxHeight: maxCardHeight } : null]} elevated>
        <View style={[styles.illustrationWrap, compact && styles.compactArt]} testID={`onboarding-art-${step.shortLabel}`}>
          <View style={compact ? styles.scaledArt : undefined}>
            <OnboardingIllustration motif={step.motif} />
          </View>
        </View>
        <Text variant="pageTitle" align="center">
          {step.title}
        </Text>
        <Text variant="body" tone="secondary" align="center">
          {step.description}
        </Text>
      </Card>
    </Animated.View>
  );
}

function AnimatedDot({
  index,
  width,
  scrollX,
  active,
  color,
  inactiveColor,
  reduceMotion,
  testID,
}: {
  readonly index: number;
  readonly width: number;
  readonly scrollX: SharedValue<number>;
  readonly active: boolean;
  readonly color: string;
  readonly inactiveColor: string;
  readonly reduceMotion: boolean;
  readonly testID: string;
}) {
  const animatedStyle = useAnimatedStyle(() => {
    const input = [(index - 1) * width, index * width, (index + 1) * width];
    return { width: interpolate(scrollX.value, input, [8, 24, 8], Extrapolation.CLAMP) };
  });
  return (
    <Animated.View
      testID={testID}
      style={[
        styles.dot,
        reduceMotion ? { width: active ? 24 : 8 } : animatedStyle,
        { backgroundColor: active ? color : inactiveColor },
      ]}
    />
  );
}

export interface OnboardingScreenProps {
  readonly onComplete?: () => void;
}

export function OnboardingScreen({ onComplete }: OnboardingScreenProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const language = useLanguage();
  const { width, height, authFormMaxWidth, fontScale } = useWindowSizeClass();
  const listRef = useRef<React.ComponentRef<typeof Animated.ScrollView>>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const { reduceMotion } = useMotionConfig();
  const scrollX = useSharedValue(0);
  const compact = height < 740 || fontScale > 1.15;
  const cardWidth = Math.min(Math.max(0, width - getHorizontalPadding(width) * 2), authFormMaxWidth);
  // Portrait cap only applies at normal text scale and only when it actually adds room
  // over the content minimum; otherwise the card stays content-driven so large text can
  // never be clipped by the cap.
  const portraitCap = Math.round(cardWidth * STEP_CARD_MAX_ASPECT);
  const maxCardHeight =
    compact || portraitCap <= STEP_CARD_MIN_HEIGHT ? undefined : portraitCap;

  const isLastStep = stepIndex >= ONBOARDING_STEPS.length - 1;
  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollX.value = event.contentOffset.x;
    },
  });

  const finishOnboarding = useCallback(
    (destination: '/(auth)/login' | '/(tabs)/home') => {
      void markOnboardingCompleted();
      if (onComplete) {
        onComplete();
        return;
      }
      router.replace(destination);
    },
    [onComplete, router],
  );

  const goToStep = (nextIndex: number) => {
    const bounded = Math.max(0, Math.min(ONBOARDING_STEPS.length - 1, nextIndex));
    setStepIndex(bounded);
    listRef.current?.scrollTo({ x: bounded * cardWidth, y: 0, animated: !reduceMotion });
  };

  const handleNext = () => {
    if (isLastStep) {
      finishOnboarding('/(auth)/login');
      return;
    }
    goToStep(stepIndex + 1);
  };

  const handleMomentumEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement } = event.nativeEvent;
    if (layoutMeasurement.width <= 0) return;
    const next = Math.round(contentOffset.x / layoutMeasurement.width);
    if (next !== stepIndex) setStepIndex(Math.max(0, Math.min(ONBOARDING_STEPS.length - 1, next)));
  };

  return (
    <Screen scroll maxWidth="auth" contentStyle={styles.container} testID="onboarding-screen">
      <View style={styles.topRow}>
        <BrandLogo size={48} />
        <Button
          label="Geç"
          accessibilityLabel={translateText('Geç', language)}
          variant="ghost"
          size="md"
          onPress={() => finishOnboarding('/(auth)/login')}
        />
      </View>

      <View style={[styles.pagerWrap, compact && styles.compactPager]}>
        <Animated.ScrollView
          tabIndex={Platform.OS === 'web' ? 0 : undefined}
          ref={listRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={onScroll}
          style={{ width: cardWidth, alignSelf: 'center', flexGrow: compact ? 0 : 1 }}
          contentContainerStyle={{ alignItems: 'stretch' }}
          onMomentumScrollEnd={handleMomentumEnd}
        >
          {ONBOARDING_STEPS.map((step, index) => (
            <AnimatedStep
              key={step.title}
              step={step}
              index={index}
              width={cardWidth}
              scrollX={scrollX}
              reduceMotion={reduceMotion}
              maxCardHeight={maxCardHeight}
              compact={compact}
            />
          ))}
        </Animated.ScrollView>
      </View>

      <View
        style={styles.dotsRow}
        accessibilityLabel={translateText(`Adım ${stepIndex + 1} / ${ONBOARDING_STEPS.length}`, language)}
      >
        {ONBOARDING_STEPS.map((step, idx) => (
          <Pressable
            key={step.title}
            onPress={() => goToStep(idx)}
            accessibilityRole="button"
            accessibilityLabel={language === 'en'
              ? `Step ${idx + 1}: ${translateText(step.title, language)}`
              : `${idx + 1}. adım: ${step.shortLabel}`}
            accessibilityState={{ selected: idx === stepIndex }}
            style={styles.dotButton}
          >
            <AnimatedDot
              index={idx}
              width={cardWidth}
              scrollX={scrollX}
              active={idx === stepIndex}
              color={colors.accent.primary}
              inactiveColor={colors.border.strong}
              reduceMotion={reduceMotion}
              testID={`onboarding-dot-${idx}`}
            />
          </Pressable>
        ))}
      </View>

      <View style={styles.footer}>
        <Button
          testID="onboarding-next"
          label={isLastStep ? 'Giriş Yap' : TR_STRINGS.common.continue}
          accessibilityLabel={translateText(isLastStep ? 'Giriş Yap' : TR_STRINGS.common.continue, language)}
          variant="primary"
          size="lg"
          fullWidth
          onPress={handleNext}
        />
        <Text variant="caption" tone="muted" align="center">
          Devam etmek için hesabınızla giriş yapın veya yeni hesap oluşturun.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingVertical: SPACING.xl,
    gap: SPACING.lg,
  },
  pagerWrap: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  compactPager: { flexGrow: 0 },
  stepSlide: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepCard: {
    minHeight: STEP_CARD_MIN_HEIGHT,
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: SPACING.lg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xxl,
  },
  compactCard: {
    minHeight: 260,
    gap: SPACING.md,
    paddingVertical: SPACING.lg,
  },
  compactArt: {
    height: 120,
    overflow: 'hidden',
  },
  scaledArt: { transform: [{ scale: 0.7 }] },
  illustrationWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
  dotButton: {
    minHeight: getMinTouchTarget(),
    minWidth: getMinTouchTarget(),
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    gap: SPACING.sm,
  },
});
