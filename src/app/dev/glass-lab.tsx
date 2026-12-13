import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { safeBack } from '@/design-system/navigation/safeBack';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { TR_STRINGS } from '@/localization';
import { useTheme } from '@/providers/ThemeProvider';
import {
  Badge,
  Card,
  EmptyState,
  Header,
  Screen,
  Segment,
  Switch,
  Text,
} from '@/design-system/primitives';
import { BRAND_COLORS, RADIUS, SPACING } from '@/design-system/tokens';
import { useWindowSizeClass } from '@/design-system/layout/useWindowSizeClass';
import { useInterruptibleSpring, useMotionConfig } from '@/design-system/motion';
import { BEUN_TABS, GlassSurface, getTabDisplayLabel } from '@/design-system/navigation';
import { isNativeGlassAvailable } from '../../../modules/beun-liquid-glass/src';

type LabTintMode = 'light' | 'dark' | 'accent';
type LabIntensityKey = '0.25' | '0.6' | '0.85' | '1';

const LAB_STRIPES = Array.from({ length: 12 }, (_, idx) => idx);
const LENS_WIDTH = 176;
const LENS_HEIGHT = 76;

export default function GlassLabScreen() {
  const router = useRouter();
  const { colors, reduceTransparency: themeReduceTransparency } = useTheme();
  const { reduceMotion } = useMotionConfig();
  const { width: viewportWidth, isNarrow } = useWindowSizeClass();

  const [glassEnabled, setGlassEnabled] = useState(true);
  const [labReduceTransparency, setLabReduceTransparency] = useState(false);
  const [forceFallback, setForceFallback] = useState(false);
  const [intensityKey, setIntensityKey] = useState<LabIntensityKey>('0.85');
  const [tintMode, setTintMode] = useState<LabTintMode>('light');
  const [activeTabIdx, setActiveTabIdx] = useState(0);
  const [trackWidth, setTrackWidth] = useState(Math.max(240, viewportWidth - SPACING.lg * 4));

  const lensWidth = isNarrow ? 148 : LENS_WIDTH;
  const trackTabWidth = Math.max(40, (trackWidth - SPACING.xs * 2) / BEUN_TABS.length);

  const patternShift = useSharedValue(0);
  const dragX = useSharedValue(isNarrow ? 12 : 24);
  const dragY = useSharedValue(28);
  const startX = useSharedValue(isNarrow ? 12 : 24);
  const startY = useSharedValue(28);

  const tabTrackTargetX = activeTabIdx * trackTabWidth;
  const { sharedValue: trackedLensX } = useInterruptibleSpring(tabTrackTargetX, {
    preset: 'activeLens',
  });

  useEffect(() => {
    cancelAnimation(patternShift);
    if (reduceMotion) {
      patternShift.value = 0;
      return;
    }
    patternShift.value = withRepeat(withTiming(-48, { duration: 2400 }), -1, true);
    return () => {
      cancelAnimation(patternShift);
    };
  }, [patternShift, reduceMotion]);

  const patternAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: patternShift.value }],
  }));

  const lensAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: dragX.value }, { translateY: dragY.value }],
  }));

  const trackedPillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: trackedLensX.value }],
  }));

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .onStart(() => {
          startX.set(dragX.value);
          startY.set(dragY.value);
        })
        .onUpdate((e) => {
          dragX.set(Math.max(0, Math.min(160, startX.value + e.translationX)));
          dragY.set(Math.max(0, Math.min(130, startY.value + e.translationY)));
        }),
    [dragX, dragY, startX, startY],
  );

  if (!__DEV__) {
    return (
      <Screen contentStyle={styles.blocked}>
        <EmptyState title={TR_STRINGS.shell.notFoundTitle} />
      </Screen>
    );
  }

  const nativeAvailable = isNativeGlassAvailable();
  const effectiveReduceTransparency = themeReduceTransparency || labReduceTransparency;
  const intensity = Number(intensityKey);

  const activePipeline = (() => {
    if (Platform.OS === 'web') return 'WEB_LAYOUT_PREVIEW';
    if (!glassEnabled || forceFallback || effectiveReduceTransparency || !nativeAvailable) {
      return 'OPAQUE_FALLBACK';
    }
    return Platform.OS === 'ios' ? 'IOS_LIQUID_GLASS' : 'ANDROID_AGSL_RENDERNODE';
  })();

  const resolvedTint =
    tintMode === 'dark'
      ? 'rgba(11,15,23,0.78)'
      : tintMode === 'accent'
        ? 'rgba(0,174,199,0.34)'
        : 'rgba(255,255,255,0.82)';

  const lensTextColor = tintMode === 'dark' ? '#FFFFFF' : '#171A1C';
  const lensSubTextColor = tintMode === 'dark' ? '#CBD5E1' : '#334155';

  return (
    <Screen scroll testID="glass-lab-screen">
      <Header
        title="GlassLab (DEV)"
        subtitle="Gerçek sahne örnekleme ve refraksiyon test yüzeyi"
        showBack
        onBack={() => safeBack(router, '/')}
      />

      <Card style={styles.section}>
        <View style={styles.statusRow}>
          <Badge
            label={`Pipeline: ${activePipeline}`}
            tone={activePipeline === 'OPAQUE_FALLBACK' ? 'warning' : 'accent'}
          />
          <Text testID="glass-lab-status-badge" variant="caption" tone="secondary">
            {`Platform: ${Platform.OS} · Native API: ${nativeAvailable ? 'HAZIR' : 'YOK/FALLBACK'}`}
          </Text>
        </View>
      </Card>

      <View testID="glass-lab-stage" style={[styles.stage, { borderColor: colors.border.strong }]}>
        <ScrollView
          testID="glass-lab-pattern"
          nestedScrollEnabled
          focusable={Platform.OS === 'web'}
          accessibilityLabel="BEUN Kırılma & Kontrast Deseni"
          contentContainerStyle={styles.patternScroll}
        >
          <Animated.View style={[styles.stripeGrid, patternAnimatedStyle]}>
            {LAB_STRIPES.map((index) => (
              <View
                key={index}
                style={[
                  styles.stripe,
                  {
                    backgroundColor:
                      index % 3 === 0
                        ? BRAND_COLORS.red.source
                        : index % 3 === 1
                          ? BRAND_COLORS.blue.source
                          : BRAND_COLORS.navy.source,
                  },
                ]}
              />
            ))}
          </Animated.View>
          <View style={styles.textBand}>
            <Text variant="sectionTitle">BEUN Kırılma & Kontrast Deseni</Text>
            <Text variant="body" tone="secondary">
              Sürüklenebilir lens altındaki yüksek kontrastlı şeritler ve metinler gerçek AGSL GPU
              örneklemesi ile bükülür; kaydırarak çerçeve senkronunu doğrulayın.
            </Text>
          </View>
        </ScrollView>

        <GestureDetector gesture={panGesture}>
          <Animated.View
            testID="glass-lab-lens"
            style={[styles.draggableLensWrapper, { width: lensWidth }, lensAnimatedStyle]}
          >
            <GlassSurface
              enabled={glassEnabled}
              intensity={intensity}
              tintColor={resolvedTint}
              cornerRadius={RADIUS.sheet}
              reduceTransparencyOverride={effectiveReduceTransparency}
              forceFallback={forceFallback}
              lensRect={{
                x: 0,
                y: 0,
                width: lensWidth,
                height: LENS_HEIGHT,
                cornerRadius: RADIUS.sheet,
              }}
              style={styles.draggableLens}
            >
              <Text variant="label" align="center" style={{ color: lensTextColor }}>
                Sürükle · Lens
              </Text>
              <Text variant="caption" align="center" style={{ color: lensSubTextColor }}>
                {`Yoğunluk ${intensity.toFixed(2)}`}
              </Text>
            </GlassSurface>
          </Animated.View>
        </GestureDetector>
      </View>

      <Card style={styles.section}>
        <Text variant="sectionTitle">Sekme Takip Lensi (Kesilebilir Spring)</Text>
        <View
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && Math.abs(w - trackWidth) > 0.5) {
              setTrackWidth(w);
            }
          }}
          style={[styles.trackCapsule, { backgroundColor: colors.surfaceMuted }]}
        >
          <Animated.View
            style={[
              styles.trackLens,
              {
                width: trackTabWidth,
                backgroundColor: colors.accent.subtle,
                borderColor: colors.accent.primary,
              },
              trackedPillStyle,
            ]}
          />
          {BEUN_TABS.map((tab, idx) => (
            <Pressable
              key={tab.name}
              accessibilityRole="button"
              onPress={() => setActiveTabIdx(idx)}
              style={styles.trackButton}
            >
              <Text
                variant="caption"
                numberOfLines={1}
                style={{
                  fontSize: isNarrow ? 10 : 11,
                  color: activeTabIdx === idx ? colors.accent.primary : colors.text.secondary,
                }}
              >
                {getTabDisplayLabel(tab, viewportWidth)}
              </Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <Card style={styles.section}>
        <Text variant="sectionTitle">Kontroller & Erişilebilirlik</Text>
        <Switch
          label="Native Cam / Refraksiyon Aktif"
          value={glassEnabled}
          onValueChange={setGlassEnabled}
        />
        <Switch
          label="Saydamlığı Azalt (Reduce Transparency)"
          value={labReduceTransparency}
          onValueChange={setLabReduceTransparency}
        />
        <Switch
          testID="glass-lab-toggle-fallback"
          label="Opak Fallback Simülasyonu (API < 33 / GPU)"
          value={forceFallback}
          onValueChange={setForceFallback}
        />

        <Text variant="label">Kırılma Yoğunluğu</Text>
        <Segment
          options={[
            { value: '0.25', label: '0.25' },
            { value: '0.6', label: '0.60' },
            { value: '0.85', label: '0.85' },
            { value: '1', label: '1.00' },
          ]}
          value={intensityKey}
          onChange={setIntensityKey}
        />

        <Text variant="label">Tint Modu</Text>
        <Segment
          options={[
            { value: 'light', label: 'Açık' },
            { value: 'dark', label: 'Koyu' },
            { value: 'accent', label: 'Turkuaz' },
          ]}
          value={tintMode}
          onChange={setTintMode}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  blocked: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    gap: SPACING.md,
  },
  statusRow: {
    gap: SPACING.xs,
    alignItems: 'flex-start',
  },
  stage: {
    height: 240,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  patternScroll: {
    padding: SPACING.md,
    gap: SPACING.md,
  },
  stripeGrid: {
    flexDirection: 'row',
    gap: SPACING.sm,
    height: 110,
  },
  stripe: {
    width: 28,
    height: '100%',
    borderRadius: RADIUS.sm,
  },
  textBand: {
    gap: SPACING.xs,
  },
  draggableLensWrapper: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: LENS_WIDTH,
    height: LENS_HEIGHT,
  },
  draggableLens: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
  },
  trackCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.pill,
    padding: SPACING.xs,
    position: 'relative',
    overflow: 'hidden',
  },
  trackLens: {
    position: 'absolute',
    left: SPACING.xs,
    top: SPACING.xs,
    height: 36,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  trackButton: {
    flex: 1,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
});
