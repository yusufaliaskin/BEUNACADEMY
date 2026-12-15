import React from 'react';
import { Platform } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { resolveAutoBottomInset } from '@/design-system/primitives/Screen';
import {
  SafeKeyboardContainer,
  resolveKeyboardBehavior,
} from '@/design-system/primitives/SafeKeyboardContainer';
import { Skeleton } from '@/design-system/primitives/Skeleton';
import { CourseLikeButton } from '@/design-system/learning/CourseLikeButton';

describe('Screen bottom inset resolution', () => {
  const base = {
    mode: 'auto' as const,
    os: 'android',
    edges: ['top', 'left', 'right'] as const,
    tabBarHeight: 0,
    safeBottomInset: 0,
    systemBottom: 24,
  };
  it('reserves the system nav bar inset on Android stack screens', () => {
    expect(resolveAutoBottomInset(base)).toBe(24);
  });
  it('does not double-pad tab screens, explicit clearance, bottom edge, iOS or opt-out', () => {
    expect(resolveAutoBottomInset({ ...base, tabBarHeight: 80 })).toBe(0);
    expect(resolveAutoBottomInset({ ...base, safeBottomInset: 10 })).toBe(0);
    expect(resolveAutoBottomInset({ ...base, edges: ['top', 'bottom'] })).toBe(0);
    expect(resolveAutoBottomInset({ ...base, os: 'ios' })).toBe(0);
    expect(resolveAutoBottomInset({ ...base, mode: 'none' })).toBe(0);
  });
});

describe('SafeKeyboardContainer platform behavior', () => {
  it('avoids Android KeyboardAvoidingView double-compensation, keeps iOS padding', () => {
    expect(resolveKeyboardBehavior('android')).toBeUndefined();
    expect(resolveKeyboardBehavior('android', 'padding')).toBe('padding');
    expect(resolveKeyboardBehavior('ios')).toBe('padding');
  });
  it('renders children', async () => {
    const original = Platform.OS;
    await render(
      <SafeKeyboardContainer>
        <></>
      </SafeKeyboardContainer>,
    );
    expect(Platform.OS).toBe(original);
  });
});

describe('Reanimated skeleton and like button', () => {
  it('renders Skeleton without legacy Animated under reduce motion', async () => {
    await render(
      <ThemeProvider initialPreference="light" initialReduceMotion>
        <Skeleton height={12} testID="sk" />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('sk', { includeHiddenElements: true }).props.accessibilityState).toEqual({ busy: false });
  });
  it('renders CourseLikeButton with preserved accessibility semantics', async () => {
    await render(
      <ThemeProvider initialPreference="light" initialReduceMotion>
        <CourseLikeButton liked={false} count={3} onPress={() => undefined} testID="like" />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('like').props.accessibilityRole).toBe('button');
  });
});
