import { StyleSheet } from 'react-native';

export const RADIUS = {
  xs: 4,
  sm: 8,
  md: 12,
  control: 14,
  input: 14,
  row: 16,
  card: 20,
  dialog: 22,
  sheet: 24,
  capsule: 9999,
  badge: 9999,
  pill: 9999,
} as const;

export const BORDER_WIDTH = {
  hairline: StyleSheet.hairlineWidth,
  thin: 1,
  focus: 2,
} as const;
