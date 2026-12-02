import React from 'react';
import { Image, StyleSheet, View, type ImageStyle, type StyleProp } from 'react-native';

const CREST_TR = require('../../../assets/brand/kurumsallogo-tr.png');

/** Kept for call-site compatibility; every variant renders the same official circular seal. */
export type BrandLogoVariant = 'crest' | 'wordmark';

export interface BrandLogoProps {
  variant?: BrandLogoVariant;
  /** Diameter in dp. Aspect ratio is always 1:1. */
  size?: number;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ImageStyle>;
}

/** Official BEÜN circular seal, unclipped and aspect-ratio preserved. */
export function BrandLogo({
  size = 48,
  accessibilityLabel = 'Zonguldak Bülent Ecevit Üniversitesi logosu',
  testID,
  style,
}: BrandLogoProps) {
  return (
    <View style={[styles.wrapper, { width: size, height: size }]}>
      <Image
        testID={testID}
        source={CREST_TR}
        resizeMode="contain"
        accessibilityRole="image"
        accessibilityLabel={accessibilityLabel}
        style={[{ width: size, height: size }, style]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});