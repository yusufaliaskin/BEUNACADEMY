import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { OnboardingScreen } from '@/features/onboarding/ui/OnboardingScreen';

const mockScrollTo = jest.fn();
let mockLanguage: 'tr' | 'en' = 'tr';

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: jest.fn(), push: jest.fn(), back: jest.fn() }) }));
jest.mock('@/features/onboarding/onboardingStorage', () => ({ markOnboardingCompleted: jest.fn() }));
jest.mock('@/localization/languageStore', () => ({
  ...jest.requireActual('@/localization/languageStore'),
  useLanguage: () => mockLanguage,
}));
jest.mock('react-native-reanimated', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const Native = jest.requireActual<typeof import('react-native')>('react-native');
  const Scroll = ReactActual.forwardRef<unknown, Record<string, unknown>>((props, ref) => {
    ReactActual.useImperativeHandle(ref, () => ({ scrollTo: (...args: unknown[]) => mockScrollTo(...args) }));
    return ReactActual.createElement(Native.ScrollView, props as never);
  });
  return {
    __esModule: true,
    default: { View: Native.View, ScrollView: Scroll, createAnimatedComponent: (component: unknown) => component },
    Extrapolation: { CLAMP: 'clamp' },
    interpolate: (_value: number, _input: readonly number[], output: readonly number[]) => output[1],
    useAnimatedScrollHandler: (handlers: { onScroll?: unknown }) => handlers.onScroll,
    useAnimatedStyle: (updater: () => unknown) => updater(),
    useReducedMotion: () => false,
    useSharedValue: (initial: number) => {
      const shared = { value: initial, set: (next: number) => { shared.value = next; } };
      return shared;
    },
    cancelAnimation: jest.fn(),
    withSpring: (value: number) => value,
    withTiming: (value: number) => value,
  };
});

function renderOnboarding(reduceMotion: boolean) {
  return render(
    <ThemeProvider initialPreference="light" initialReduceMotion={reduceMotion}>
      <OnboardingScreen />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockScrollTo.mockReset();
  mockLanguage = 'tr';
});

test('reduced motion keeps onboarding step changes and pager dots static', async () => {
  await renderOnboarding(true);

  const activeDotStyle = screen.getByTestId('onboarding-dot-0').props.style as readonly Record<string, unknown>[];
  expect(activeDotStyle).toEqual(expect.arrayContaining([expect.objectContaining({ width: 24 })]));

  await fireEvent.press(screen.getByRole('button', { name: '2. adım: İlerle' }));
  expect(mockScrollTo).toHaveBeenCalledWith(expect.objectContaining({ animated: false }));
});

test('onboarding step changes keep normal motion when reduced motion is off', async () => {
  await renderOnboarding(false);
  await fireEvent.press(screen.getByRole('button', { name: '2. adım: İlerle' }));
  expect(mockScrollTo).toHaveBeenCalledWith(expect.objectContaining({ animated: true }));
});

test('English onboarding localizes the visible copy and screen reader labels', async () => {
  mockLanguage = 'en';
  await renderOnboarding(false);

  expect(screen.getByText('BEUN Learning Space')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Step 2: At Your Own Pace' })).toBeTruthy();
  expect(screen.getByLabelText('Step 1 / 3')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
});
