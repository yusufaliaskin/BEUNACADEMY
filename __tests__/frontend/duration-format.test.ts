import { TR_STRINGS } from '@/localization';

const format = TR_STRINGS.learning.durationMinutes;

it('formats course durations as hours and minutes without a zero minute suffix', () => {
  expect(format(15)).toBe('15 dk');
  expect(format(60)).toBe('1 sa');
  expect(format(90)).toBe('1 sa 30 dk');
  expect(format(120)).toBe('2 sa');
  expect(format(320)).toBe('5 sa 20 dk');
  expect(format(330)).toBe('5 sa 30 dk');
  expect(format(480)).toBe('8 sa');
});

it('handles invalid or empty durations without producing NaN text', () => {
  expect(format(0)).toBe('—');
  expect(format(-5)).toBe('—');
  expect(format(Number.NaN)).toBe('—');
});
