import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import type { PublicQuestionDto, QuizAnswerPayload } from '@/contracts/models';
import { sanitizeMediaUri } from '@/features/learning/domain/lessonContent';
import { QuizOption } from '@/design-system/learning';
import { Button, Card, Icon, Text } from '@/design-system/primitives';
import { BORDER_WIDTH, RADIUS, SPACING } from '@/design-system/tokens';
import { useTheme } from '@/providers/ThemeProvider';

export interface ImageQuestionProps {
  question: Extract<PublicQuestionDto, { type: 'image' }>;
  value: Extract<QuizAnswerPayload, { type: 'image' }> | undefined;
  onChange: (answer: Extract<QuizAnswerPayload, { type: 'image' }>) => void;
  disabled?: boolean;
}

function clampNorm(n: number): number {
  return Math.round(Math.max(0, Math.min(1, n)) * 100) / 100;
}

/**
 * Image question supporting aspect-ratio container, loading/error fallback,
 * `region` interactive overlays + screen-reader region list, and `point` coordinate marking + accessible nudge controls.
 */
export function ImageQuestion({
  question,
  value,
  onChange,
  disabled = false,
}: ImageQuestionProps) {
  const { colors } = useTheme();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [layoutSize, setLayoutSize] = useState({ width: 320, height: 180 });

  const safeImageUrl = sanitizeMediaUri(question.imageUrl);
  const aspectRatio = question.aspectRatio > 0 ? question.aspectRatio : 16 / 9;

  const selectedRegionId =
    value?.selection.kind === 'region' ? value.selection.regionId : null;
  const selectedPoint =
    value?.selection.kind === 'point' ? value.selection : null;

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setLayoutSize({ width, height });
    }
  };

  const handlePointNudge = (dx: number, dy: number) => {
    if (disabled) return;
    const base = selectedPoint ?? { kind: 'point' as const, xNorm: 0.5, yNorm: 0.5 };
    onChange({
      type: 'image',
      selection: {
        kind: 'point',
        xNorm: clampNorm(base.xNorm + dx),
        yNorm: clampNorm(base.yNorm + dy),
      },
    });
  };

  return (
    <View testID={`image-question-${question.id}`} style={styles.container}>
      {!safeImageUrl ? (
        <Card testID={`unsafe-image-question-${question.id}`}>
          <View style={styles.rowGap}>
            <Icon name="shield-outline" size={22} tone="warning" />
            <Text variant="label">Görsel kaynağı güvenlik nedeniyle gösterilemiyor</Text>
          </View>
          {question.imageAlt ? (
            <Text variant="caption" tone="secondary">
              {question.imageAlt}
            </Text>
          ) : null}
        </Card>
      ) : (
        <Card padded={false} style={styles.imageCard}>
          <Pressable
            disabled={disabled || question.selectionMode !== 'point'}
            onLayout={handleLayout}
            onPress={(e) => {
              if (disabled || question.selectionMode !== 'point') return;
              const { locationX, locationY } = e.nativeEvent;
              const xNorm = clampNorm(locationX / Math.max(1, layoutSize.width));
              const yNorm = clampNorm(locationY / Math.max(1, layoutSize.height));
              onChange({
                type: 'image',
                selection: { kind: 'point', xNorm, yNorm },
              });
            }}
            accessibilityLabel={question.imageAlt || 'Soru görseli'}
            style={[
              styles.imageBox,
              {
                aspectRatio,
                backgroundColor: colors.surfaceMuted,
              },
            ]}
          >
            {failed ? (
              <View style={styles.fallbackBox} testID={`image-fallback-${question.id}`}>
                <Icon name="image-outline" size={28} tone="muted" />
                <Text variant="label" tone="secondary" align="center">
                  Görsel yüklenemedi
                </Text>
                {question.imageAlt ? (
                  <Text variant="caption" tone="muted" align="center">
                    {question.imageAlt}
                  </Text>
                ) : null}
              </View>
            ) : (
              <>
                <Image
                  source={{ uri: safeImageUrl }}
                  accessibilityLabel={question.imageAlt || 'Soru görseli'}
                  resizeMode="contain"
                  style={styles.image}
                  onLoadEnd={() => setLoading(false)}
                  onError={() => {
                    setLoading(false);
                    setFailed(true);
                  }}
                />
                {loading ? (
                  <View style={styles.loaderOverlay}>
                    <ActivityIndicator size="small" color={colors.accent.primary} />
                  </View>
                ) : null}
              </>
            )}

            {!failed && question.selectionMode === 'region'
              ? question.regions.map((region) => {
                  const isSelected = selectedRegionId === region.regionId;
                  return (
                    <Pressable
                      key={region.regionId}
                      testID={`image-overlay-region-${region.regionId}`}
                      disabled={disabled}
                      onPress={() =>
                        onChange({
                          type: 'image',
                          selection: { kind: 'region', regionId: region.regionId },
                        })
                      }
                      accessibilityRole="button"
                      accessibilityLabel={`Bölge: ${region.label}`}
                      accessibilityState={{ selected: isSelected, disabled }}
                      style={[
                        styles.regionOverlay,
                        {
                          left: `${region.xNorm * 100}%`,
                          top: `${region.yNorm * 100}%`,
                          width: `${region.widthNorm * 100}%`,
                          height: `${region.heightNorm * 100}%`,
                          borderRadius: region.shape === 'circle' ? RADIUS.pill : RADIUS.sm,
                          borderColor: isSelected ? colors.accent.primary : colors.border.strong,
                          backgroundColor: isSelected ? colors.accent.subtle : colors.surfaceGlass,
                        },
                      ]}
                    >
                      <View
                        pointerEvents="none"
                        style={[styles.regionLabel, { backgroundColor: colors.surface }]}
                      >
                        <Text variant="caption" numberOfLines={1}>
                          {region.label}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })
              : null}

            {question.selectionMode === 'point' && selectedPoint ? (
              <View
                pointerEvents="none"
                testID="image-point-marker"
                style={[
                  styles.pointMarker,
                  {
                    left: `${selectedPoint.xNorm * 100}%`,
                    top: `${selectedPoint.yNorm * 100}%`,
                    backgroundColor: colors.accent.primary,
                    borderColor: colors.accent.onPrimary,
                  },
                ]}
              />
            ) : null}
          </Pressable>
        </Card>
      )}

      {question.imageAlt && !failed ? (
        <Text variant="caption" tone="secondary">
          Görsel açıklaması: {question.imageAlt}
        </Text>
      ) : null}

      {question.selectionMode === 'region' ? (
        <View style={styles.a11yList}>
          <Text variant="label" tone="secondary">
            Bölge Seçimi (Erişilebilir Liste)
          </Text>
          {question.regions.map((region) => (
            <QuizOption
              key={region.regionId}
              testID={`image-a11y-region-${region.regionId}`}
              label={region.label}
              mode="single"
              selected={selectedRegionId === region.regionId}
              disabled={disabled}
              onPress={() =>
                onChange({
                  type: 'image',
                  selection: { kind: 'region', regionId: region.regionId },
                })
              }
            />
          ))}
        </View>
      ) : (
        <Card testID="image-point-a11y-controls" style={styles.pointCard}>
          <Text variant="label">Nokta Koordinatı (Erişilebilir Kontrol)</Text>
          <Text variant="caption" tone="secondary" tabular>
            {selectedPoint
              ? `Seçili konum: X %${Math.round(selectedPoint.xNorm * 100)}, Y %${Math.round(selectedPoint.yNorm * 100)}`
              : 'Görsele dokunun veya aşağıdaki düğmelerle nokta belirleyin.'}
          </Text>
          <View style={styles.nudgeRow}>
            <Button
              testID="image-point-center-btn"
              label="Merkezi İşaretle"
              variant="secondary"
              size="md"
              disabled={disabled}
              onPress={() =>
                onChange({
                  type: 'image',
                  selection: { kind: 'point', xNorm: 0.5, yNorm: 0.5 },
                })
              }
            />
            <Button
              label="Sola"
              variant="secondary"
              size="md"
              disabled={disabled}
              onPress={() => handlePointNudge(-0.1, 0)}
            />
            <Button
              label="Sağa"
              variant="secondary"
              size="md"
              disabled={disabled}
              onPress={() => handlePointNudge(0.1, 0)}
            />
          </View>
          <View style={styles.nudgeRow}>
            <Button
              label="Yukarı"
              variant="secondary"
              size="md"
              disabled={disabled}
              onPress={() => handlePointNudge(0, -0.1)}
            />
            <Button
              label="Aşağı"
              variant="secondary"
              size="md"
              disabled={disabled}
              onPress={() => handlePointNudge(0, 0.1)}
            />
          </View>
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  rowGap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  imageCard: {
    overflow: 'hidden',
  },
  imageBox: {
    width: '100%',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  loaderOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackBox: {
    padding: SPACING.lg,
    alignItems: 'center',
    gap: SPACING.xs,
  },
  regionOverlay: {
    position: 'absolute',
    borderWidth: BORDER_WIDTH.focus,
    alignItems: 'center',
    justifyContent: 'flex-end',
    padding: SPACING.xs,
  },
  regionLabel: {
    maxWidth: '100%',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs / 2,
    borderRadius: RADIUS.pill,
    opacity: 0.92,
  },
  pointMarker: {
    position: 'absolute',
    width: 18,
    height: 18,
    marginLeft: -9,
    marginTop: -9,
    borderRadius: RADIUS.pill,
    borderWidth: BORDER_WIDTH.focus,
  },
  a11yList: {
    gap: SPACING.sm,
  },
  pointCard: {
    gap: SPACING.sm,
  },
  nudgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
});
