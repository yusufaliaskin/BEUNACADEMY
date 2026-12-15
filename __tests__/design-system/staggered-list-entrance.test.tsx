import React, { StrictMode } from 'react';
import { Text } from 'react-native';
import { act, cleanup, render } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { StaggeredListEntrance } from '@/design-system/motion/StaggeredListEntrance';

const mockWithTiming = jest.fn((value: number, _config?: unknown) => value);

jest.mock('react-native-reanimated', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const Native = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: { View: Native.View, createAnimatedComponent: (component: unknown) => component },
    useAnimatedStyle: (updater: () => unknown) => updater(),
    useReducedMotion: () => false,
    useSharedValue: (initial: number) => ReactActual.useRef({ value: initial }).current,
    Easing: {
      out: (fn: unknown) => fn,
      inOut: (fn: unknown) => fn,
      cubic: jest.fn(),
      ease: jest.fn(),
    },
    cancelAnimation: jest.fn(),
    withTiming: (value: number, config?: unknown) => mockWithTiming(value, config),
  };
});

describe('StaggeredListEntrance (MOT-1)', () => {
  beforeEach(() => {
    mockWithTiming.mockClear();
  });

  afterEach(async () => {
    await cleanup();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('renders immediately at full opacity without scheduling stagger delay when reduceMotion is enabled', async () => {
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');

    const view = await render(
      <ThemeProvider initialPreference="light" initialReduceMotion>
        <StaggeredListEntrance index={5} staggerMs={100} testID="stagger-reduced">
          <Text>Azaltılmış hareket</Text>
        </StaggeredListEntrance>
      </ThemeProvider>,
    );

    const item = view.getByTestId('stagger-reduced');
    expect(item.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ opacity: 1 })]),
    );
    expect(mockWithTiming).not.toHaveBeenCalled();
    expect(setTimeoutSpy.mock.calls.some(([, delay]) => delay === 500)).toBe(false);
  });

  it('still schedules and runs entrance reveal after StrictMode remount cancels the initial stagger timer', async () => {
    jest.useFakeTimers();

    await render(
      <StrictMode>
        <ThemeProvider initialPreference="light" initialReduceMotion={false}>
          <StaggeredListEntrance index={2} staggerMs={40} testID="stagger-item">
            <Text>Öğe</Text>
          </StaggeredListEntrance>
        </ThemeProvider>
      </StrictMode>,
    );

    expect(mockWithTiming).not.toHaveBeenCalled();

    await act(() => {
      jest.runAllTimers();
    });

    expect(mockWithTiming).toHaveBeenCalledWith(1, expect.any(Object));
    expect(mockWithTiming).toHaveBeenCalledWith(0, expect.any(Object));
  });
});
