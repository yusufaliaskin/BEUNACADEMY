import React from 'react';
import { View } from 'react-native';
import { Segment, Text } from '@/design-system/primitives';
import { SPACING } from '@/design-system/tokens';
import { READING_LINE_HEIGHT_OPTIONS, READING_SCALE_OPTIONS } from '../hooks/useReadingScale';

export interface ReadingScaleControlProps {
  readonly scale: number;
  readonly onChange: (scale: number) => void;
  readonly lineHeightScale?: number;
  readonly onLineHeightChange?: (scale: number) => void;
  readonly label?: string;
  readonly testID?: string;
}

export function ReadingScaleControl({
  scale,
  onChange,
  lineHeightScale,
  onLineHeightChange,
  label = 'Okuma boyutu',
  testID = 'reading-size',
}: ReadingScaleControlProps) {
  const closest = READING_SCALE_OPTIONS.reduce(
    (best, option) =>
      Math.abs(option.value - scale) < Math.abs(best.value - scale) ? option : best,
    READING_SCALE_OPTIONS[1],
  );

  return (
    <View style={{ gap: SPACING.sm }}>
      <Text variant="label" tone="secondary">
        {label}
      </Text>
      <Segment
        options={READING_SCALE_OPTIONS.map((option) => ({
          value: String(option.value),
          label: option.label,
        }))}
        value={String(closest.value)}
        onChange={(next) => onChange(Number(next))}
        testID={testID}
      />
      {onLineHeightChange ? (
        <>
          <Text variant="label" tone="secondary">
            Satır aralığı
          </Text>
          <Segment
            options={READING_LINE_HEIGHT_OPTIONS.map((option) => ({
              value: String(option.value),
              label: option.label,
            }))}
            value={String(lineHeightScale ?? 1)}
            onChange={(next) => onLineHeightChange(Number(next))}
            testID="reading-line-height"
          />
        </>
      ) : null}
    </View>
  );
}
