import React from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import type { IconName } from '@/design-system/primitives/Icon';

export type CoverMotif = 'code' | 'web' | 'data' | 'shield' | 'ai' | 'abstract';

const MOTIF_BY_ICON: Partial<Record<IconName, CoverMotif>> = {
  'code-slash-outline': 'code',
  'globe-outline': 'web',
  'server-outline': 'data',
  'shield-checkmark-outline': 'shield',
  'hardware-chip-outline': 'ai',
  'school-outline': 'abstract',
};

export function coverMotifForIcon(icon: IconName): CoverMotif {
  return MOTIF_BY_ICON[icon] ?? 'abstract';
}

/**
 * 320×180 design box with a safe inset that survives `slice` cropping down to a 4:3
 * container: motif geometry is mapped into x∈[40,280], y∈[24,156], so no stroke is cut by
 * the container edge or by the card's rounded corners. The same inset clears the
 * bottom-left icon bubble and label slot that `CourseCover` reserves.
 */
const MOTIF_TRANSFORM = 'translate(13 0) scale(0.9)';

interface CourseCoverArtProps {
  readonly motif: CoverMotif;
  readonly accent: string;
}

/**
 * Deterministic, brand-palette cover illustration per subject. Decorative only;
 * the parent carries the accessibility label. Drawn at a 16:9 design size and
 * cropped with `slice` so any container ratio stays filled.
 */
export function CourseCoverArt({ motif, accent }: CourseCoverArtProps) {
  return (
    <Svg
      pointerEvents="none"
      width="100%"
      height="100%"
      viewBox="0 0 320 180"
      preserveAspectRatio="xMidYMid slice"
      style={{ position: 'absolute', top: 0, left: 0 }}
    >
      {/* Corner tint only: kept well below the motif weight so it never competes with the
          icon bubble or the line art (was a 0.10 blob crossing the motif). */}
      <G opacity={0.06} fill={accent}>
        <Circle cx={306} cy={14} r={76} />
      </G>
      <G
        opacity={0.24}
        stroke={accent}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        transform={MOTIF_TRANSFORM}
      >
        {motif === 'code' ? (
          <>
            <Rect x={196} y={26} width={100} height={66} rx={12} opacity={0.5} />
            <Path d="M224 44 L208 59 L224 74" />
            <Path d="M268 44 L284 59 L268 74" />
            <Path d="M254 38 L238 80" opacity={0.7} />
            <Path d="M30 34 H120" opacity={0.5} />
            <Path d="M30 50 H96" opacity={0.35} />
          </>
        ) : null}
        {motif === 'web' ? (
          <>
            <Rect x={192} y={24} width={104} height={74} rx={10} opacity={0.55} />
            <Path d="M192 42 H296" opacity={0.7} />
            <Circle cx={203} cy={33} r={2.6} fill={accent} stroke="none" />
            <Circle cx={212} cy={33} r={2.6} fill={accent} stroke="none" />
            <Circle cx={221} cy={33} r={2.6} fill={accent} stroke="none" />
            <Path d="M204 58 H284" opacity={0.5} />
            <Path d="M204 70 H258" opacity={0.4} />
            <Path d="M204 82 H272" opacity={0.3} />
          </>
        ) : null}
        {motif === 'data' ? (
          <>
            <Rect x={206} y={28} width={76} height={26} rx={13} opacity={0.55} />
            <Rect x={206} y={62} width={76} height={26} rx={13} opacity={0.45} />
            <Rect x={206} y={96} width={76} height={26} rx={13} opacity={0.35} />
            <Path d="M218 41 H270" opacity={0.6} />
            <Path d="M218 75 H270" opacity={0.5} />
            <Path d="M218 109 H270" opacity={0.4} />
            <Circle cx={62} cy={44} r={24} opacity={0.3} />
            <Path d="M62 20 V68" opacity={0.25} />
          </>
        ) : null}
        {motif === 'shield' ? (
          <>
            <Path d="M246 26 L286 40 V72 C286 96 268 112 246 120 C224 112 206 96 206 72 V40 Z" opacity={0.55} />
            <Path d="M230 70 L242 84 L264 58" opacity={0.9} />
            <Path d="M32 44 H108" opacity={0.3} />
            <Path d="M32 60 H86" opacity={0.22} />
          </>
        ) : null}
        {motif === 'ai' ? (
          <>
            <Rect x={216} y={40} width={64} height={64} rx={12} opacity={0.55} />
            <Rect x={238} y={62} width={20} height={20} rx={5} opacity={0.8} />
            <Path d="M216 56 H200 M216 72 H200 M216 88 H200 M280 56 H296 M280 72 H296 M280 88 H296" opacity={0.45} />
            <Path d="M232 40 V24 M248 40 V24 M264 40 V24 M232 104 V120 M248 104 V120 M264 104 V120" opacity={0.35} />
            <Circle cx={148} cy={118} r={5} opacity={0.7} />
            <Path d="M148 118 L216 72" opacity={0.3} />
            <Path d="M148 118 L216 88" opacity={0.22} />
          </>
        ) : null}
        {motif === 'abstract' ? (
          <>
            <Circle cx={252} cy={68} r={48} opacity={0.4} />
            <Circle cx={252} cy={68} r={30} opacity={0.5} />
            <Path d="M32 44 H132" opacity={0.35} />
            <Path d="M32 60 H104" opacity={0.25} />
          </>
        ) : null}
      </G>
    </Svg>
  );
}
