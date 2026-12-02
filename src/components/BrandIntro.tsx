import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { BrandLogo, Text } from '@/design-system/primitives';
import { useMotionConfig } from '@/design-system/motion/useMotionConfig';
import { createTimingConfig, SPRING_PRESETS } from '@/design-system/motion/springs';

let hasShownThisProcess = false;

const NAVY = '#0B1530';

/**
 * Cold-start brand intro shown once per process after the native splash. Purely
 * cinematic: app data loads behind it, and it never adds an artificial wait.
 */
export function BrandIntro() {
  const [visible, setVisible] = useState(!hasShownThisProcess);
  // The overlay stays mounted while it fades out; stop intercepting touches as soon
  // as the fade starts so a tap during the transition reaches the app underneath.
  const [blocking, setBlocking] = useState(true);
  const { reduceMotion } = useMotionConfig();
  const overlayOpacity = useSharedValue(1);
  const glowOpacity = useSharedValue(0);
  const glowScale = useSharedValue(0.92);
  const glowShift = useSharedValue(-18);
  const logoOpacity = useSharedValue(0);
  const logoScale = useSharedValue(0.88);
  const titleOpacity = useSharedValue(0);
  const titleShift = useSharedValue(10);
  const accentWidth = useSharedValue(0);

  useEffect(() => {
    if (!visible) return;
    hasShownThisProcess = true;
    // Safety net: never keep the intro on screen if an animation callback is missed.
    const fallback = setTimeout(() => {
      hasShownThisProcess = true;
      setVisible(false);
    }, 1400);
    const releaseInput = setTimeout(() => setBlocking(false), reduceMotion ? 500 : 700);
    if (reduceMotion) {
      glowOpacity.value = 0.4;
      glowScale.value = 1.04;
      glowShift.value = 0;
      logoOpacity.value = 1;
      logoScale.value = 1;
      titleOpacity.value = 1;
      titleShift.value = 0;
      accentWidth.value = 1;
      overlayOpacity.value = withDelay(500, withTiming(0, { duration: 120 }, (finished) => {
        if (finished) runOnJS(setVisible)(false);
      }));
      return () => {
        clearTimeout(fallback);
        clearTimeout(releaseInput);
      };
    }

    glowOpacity.value = withTiming(0.5, createTimingConfig('screen', 'decelerate'));
    glowScale.value = withTiming(1.04, createTimingConfig('screen', 'decelerate'));
    glowShift.value = withTiming(0, createTimingConfig('screen', 'decelerate'));
    logoOpacity.value = withDelay(100, withTiming(1, createTimingConfig('screen', 'decelerate')));
    logoScale.value = withDelay(100, withSpring(1, SPRING_PRESETS.brand));
    titleOpacity.value = withDelay(300, withTiming(1, createTimingConfig('screen', 'decelerate')));
    titleShift.value = withDelay(300, withTiming(0, createTimingConfig('screen', 'decelerate')));
    accentWidth.value = withDelay(420, withTiming(1, createTimingConfig('screen', 'decelerate')));
    overlayOpacity.value = withDelay(
      700,
      withTiming(0, createTimingConfig('screen', 'accelerate'), (finished) => {
        if (finished) runOnJS(setVisible)(false);
      }),
    );
    return () => {
      clearTimeout(fallback);
      clearTimeout(releaseInput);
    };
  }, [visible, reduceMotion, overlayOpacity, glowOpacity, glowScale, glowShift, logoOpacity, logoScale, titleOpacity, titleShift, accentWidth]);

  const overlayStyle = useAnimatedStyle(() => ({ opacity: overlayOpacity.value }));
  const glowStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
    transform: [{ translateX: glowShift.value }, { scale: glowScale.value }],
  }));
  const logoStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ scale: logoScale.value }],
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: titleOpacity.value,
    transform: [{ translateY: titleShift.value }],
  }));
  const accentStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: accentWidth.value }],
  }));

  if (!visible) return null;

  return (
    <Animated.View
      style={[styles.overlay, overlayStyle]}
      pointerEvents={blocking ? 'auto' : 'none'}
      accessibilityLabel="BEÜN Academy açılıyor"
      testID="brand-intro"
    >
      <Animated.View style={[styles.glowCanvas, glowStyle]} pointerEvents="none">
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 390 844"
          preserveAspectRatio="xMidYMid slice"
        >
          <Defs>
            <RadialGradient id="beunIntroBlue" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor="#2F6BFF" stopOpacity="0.42" />
              <Stop offset="0.55" stopColor="#0B47D6" stopOpacity="0.16" />
              <Stop offset="1" stopColor="#0B47D6" stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="beunIntroRed" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor="#F32B3A" stopOpacity="0.30" />
              <Stop offset="0.6" stopColor="#E30A17" stopOpacity="0.12" />
              <Stop offset="1" stopColor="#E30A17" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Circle cx={195} cy={422} r={280} fill="url(#beunIntroBlue)" />
          <Circle cx={195} cy={422} r={150} fill="url(#beunIntroRed)" />
        </Svg>
      </Animated.View>
      <Animated.View style={logoStyle}>
        <BrandLogo size={104} testID="brand-intro-logo" />
      </Animated.View>
      <Animated.View style={titleStyle}>
        <Text variant="pageTitle" style={styles.title}>BEÜN Academy</Text>
      </Animated.View>
      <Animated.View style={[styles.accent, accentStyle]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: NAVY,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    gap: 18,
    zIndex: 1000,
    elevation: 1000,
  },
  glowCanvas: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  title: { color: '#F7F9FC' },
  accent: { width: 64, height: 3, borderRadius: 2, backgroundColor: '#E30A17', transformOrigin: 'left' },
});
