import React from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

export type OnboardingMotif = 'discover' | 'progress' | 'verify';

const NAVY = '#0B1530';
const RED = '#E30A17';
const BLUE = '#0032A0';
const TINT_BLUE = '#E8EEFB';
const TINT_RED = '#FBEAEC';
const PAPER = '#FFFFFF';

/**
 * Original BEÜN onboarding illustrations: geometric, brand-palette (navy/red/blue,
 * no teal). Decorative only — the surrounding screen provides the accessible text.
 */
export function OnboardingIllustration({ motif }: { motif: OnboardingMotif }) {
  return (
    <Svg
      pointerEvents="none"
      width={232}
      height={168}
      viewBox="0 0 232 168"
    >
      <Circle cx={116} cy={84} r={78} fill={TINT_BLUE} opacity={0.7} />
      <Circle cx={190} cy={30} r={14} fill={TINT_RED} />
      <Circle cx={38} cy={138} r={8} fill={TINT_RED} />
      {motif === 'discover' ? <DiscoverArt /> : null}
      {motif === 'progress' ? <ProgressArt /> : null}
      {motif === 'verify' ? <VerifyArt /> : null}
    </Svg>
  );
}

function DiscoverArt() {
  return (
    <G>
      <G transform="rotate(-8 116 84)">
        <Rect x={62} y={58} width={104} height={70} rx={12} fill={PAPER} stroke={BLUE} strokeWidth={2} opacity={0.55} />
      </G>
      <Rect x={70} y={48} width={104} height={72} rx={12} fill={PAPER} stroke={NAVY} strokeWidth={2.5} />
      <Rect x={82} y={62} width={58} height={7} rx={3.5} fill={NAVY} opacity={0.85} />
      <Rect x={82} y={76} width={78} height={5} rx={2.5} fill={NAVY} opacity={0.35} />
      <Rect x={82} y={88} width={66} height={5} rx={2.5} fill={NAVY} opacity={0.25} />
      <G transform="rotate(9 78 114)">
        <Rect x={62} y={104} width={92} height={44} rx={10} fill={PAPER} stroke={RED} strokeWidth={2} />
        <Circle cx={80} cy={126} r={9} fill={TINT_RED} />
        <Path d="M76 126 l3 3 6 -6" stroke={RED} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <Rect x={96} y={117} width={44} height={5} rx={2.5} fill={NAVY} opacity={0.7} />
        <Rect x={96} y={127} width={30} height={5} rx={2.5} fill={NAVY} opacity={0.3} />
      </G>
    </G>
  );
}

function ProgressArt() {
  return (
    <G>
      <G transform="rotate(-12 150 60)">
        <Circle cx={150} cy={60} r={26} fill={PAPER} stroke={NAVY} strokeWidth={2.5} />
        <Path d="M150 42 a18 18 0 0 1 18 18" stroke={RED} strokeWidth={4} fill="none" strokeLinecap="round" />
        <Circle cx={150} cy={60} r={4} fill={NAVY} />
      </G>
      <Rect x={54} y={112} width={26} height={20} rx={6} fill={TINT_BLUE} stroke={BLUE} strokeWidth={2} />
      <Rect x={88} y={96} width={26} height={36} rx={6} fill={TINT_BLUE} stroke={BLUE} strokeWidth={2} />
      <Rect x={122} y={78} width={26} height={54} rx={6} fill={NAVY} />
      <Circle cx={67} cy={96} r={7} fill={PAPER} stroke={RED} strokeWidth={2.5} />
      <Circle cx={101} cy={80} r={7} fill={PAPER} stroke={RED} strokeWidth={2.5} />
      <Circle cx={135} cy={62} r={7} fill={RED} />
      <Path d="M67 96 C 84 84, 96 88, 101 80 S 124 68, 135 62" stroke={RED} strokeWidth={2} fill="none" strokeDasharray="4 5" strokeLinecap="round" />
      <Path d="M158 96 l10 -8 8 10 18 -22" stroke={NAVY} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={0.5} />
    </G>
  );
}

function VerifyArt() {
  return (
    <G>
      <Path
        d="M116 40 l40 14 v30 c0 26 -18 42 -40 50 c-22 -8 -40 -24 -40 -50 v-30 z"
        fill={PAPER}
        stroke={NAVY}
        strokeWidth={2.5}
      />
      <Path
        d="M116 52 l28 10 v22 c0 19 -13 31 -28 37 c-15 -6 -28 -18 -28 -37 v-22 z"
        fill={TINT_BLUE}
        stroke={BLUE}
        strokeWidth={1.5}
        opacity={0.9}
      />
      <Path d="M102 92 l9 9 21 -22" stroke={RED} strokeWidth={5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={72} cy={58} r={5} fill={RED} />
      <Circle cx={166} cy={104} r={6} fill={BLUE} opacity={0.8} />
      <Circle cx={158} cy={44} r={3.5} fill={NAVY} opacity={0.5} />
    </G>
  );
}
