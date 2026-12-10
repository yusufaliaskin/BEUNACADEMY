import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { RootProviders } from '@/providers/RootProviders';
import IndexScreen from '@/app/index';
import NotFoundScreen from '@/app/+not-found';
import DevGalleryScreen from '@/app/dev/gallery';

jest.mock('react-native-reanimated', () => {
  const View = jest.requireActual<typeof import('react-native')>('react-native').View;
  return { __esModule: true, default: { View, createAnimatedComponent: (component: unknown) => component }, FadeIn: { duration: () => ({}) }, FadeOut: { duration: () => ({}) },
    LinearTransition: { duration: () => ({}) }, useAnimatedStyle: (fn: () => unknown) => fn(),
    useSharedValue: (value: number) => ({ value, set: jest.fn() }), useReducedMotion: () => false,
    withTiming: (value: number) => value, withSpring: (value: number) => value, cancelAnimation: jest.fn(),
    // Progress/Skeleton motion presets call `Easing.out(Easing.cubic)` at render time.
    Easing: {
      out: (fn: (t: number) => number) => fn,
      in: (fn: (t: number) => number) => fn,
      bezier: () => (t: number) => t,
      quad: (t: number) => t,
      cubic: (t: number) => t,
      linear: (t: number) => t,
    },
    interpolate: (value: number, input: readonly number[], output: readonly number[]) => {
      if (value <= input[0]!) return output[0]!;
      const last = input.length - 1;
      if (value >= input[last]!) return output[last]!;
      for (let i = 0; i < last; i += 1) {
        const from = input[i]!;
        const to = input[i + 1]!;
        if (value <= to) {
          const progress = to === from ? 0 : (value - from) / (to - from);
          return output[i]! + progress * (output[i + 1]! - output[i]!);
        }
      }
      return output[last]!;
    },
    Extrapolation: { CLAMP: 'clamp', EXTEND: 'extend', IDENTITY: 'identity' } };
});

const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  Stack: {
    Screen: () => null,
  },
  useRouter: () => ({
    push: jest.fn(),
    replace: mockReplace,
    back: jest.fn(),
  }),
}));

describe('F1 Mobile Shell & Routes', () => {
  beforeEach(() => {
    mockReplace.mockClear();
  });

  it('renders IndexScreen in loading state when AuthGate is resolving', async () => {
    await render(
      <RootProviders initialAuthStatus="loading">
        <IndexScreen />
      </RootProviders>,
    );
    expect(screen.getByTestId('splash-brand-logo')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('redirects unauthenticated IndexScreen to onboarding without fake dashboard', async () => {
    await render(
      <RootProviders initialAuthStatus="unauthenticated">
        <IndexScreen />
      </RootProviders>,
    );
    expect(screen.getByTestId('splash-brand-logo')).toBeTruthy();
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/onboarding');
  });

  it('renders NotFoundScreen with Turkish recovery copy', async () => {
    await render(
      <RootProviders>
        <NotFoundScreen />
      </RootProviders>,
    );
    expect(screen.getByText('Sayfa Bulunamadı')).toBeTruthy();
    expect(screen.getByText('Bağlantı eski olabilir veya sayfa taşınmış olabilir.')).toBeTruthy();
    expect(screen.getByText('Ana sayfaya dön')).toBeTruthy();
  });

  it('renders DevGalleryScreen in __DEV__ mode with official BrandLogo and shared components', async () => {
    await render(
      <RootProviders>
        <DevGalleryScreen />
      </RootProviders>,
    );
    expect(screen.getByText('Bileşen Galerisi (DEV)')).toBeTruthy();
  });
});
