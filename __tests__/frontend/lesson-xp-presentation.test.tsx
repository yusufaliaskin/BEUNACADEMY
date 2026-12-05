import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ok } from '@/contracts/errors';
import { LessonScreen } from '@/features/learning/ui/LessonScreen';

const mockComplete = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/providers/AppServicesProvider', () => ({ useOptionalAppServices: () => ({ getLessonCompletionIntent: jest.fn().mockResolvedValue({ ok: true, data: null }) }) }));
jest.mock('@/providers/AuthGateContext', () => ({ useAuthGate: () => ({ session: { user: { id: 'a' } } }) }));
jest.mock('@/providers/ThemeProvider', () => ({ ThemeProvider: ({ children }: { children: React.ReactNode }) => children, useTheme: () => ({ colors: { canvas: '#fff', surfaceElevated: '#fff', surfaceMuted: '#fff', border: { subtle: '#000' }, text: { secondary: '#000' }, brand: { primary: '#000' }, accent: { primary: '#000', subtle: '#eee' } }, themePreference: 'light' }) }));
jest.mock('@/features/learning/ui/LessonBlockRenderer', () => ({
  LessonBlockRenderer: () => null,
  omitLeadingHeadingRepeatingTitle: (blocks: readonly unknown[]) => blocks,
}));
jest.mock('@/features/media/ui/MiniVideoPlayer', () => ({ MiniVideoPlayer: () => null }));
jest.mock('@/design-system/primitives', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactActual = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Native = require('react-native');
  const Container = ({ children }: { children?: React.ReactNode }) => ReactActual.createElement(Native.View, null, children);
  return {
    Screen: Container, Card: Container, Header: Container, ErrorState: Container, Skeleton: Container,
    OfflineBanner: Container, Badge: Container, Icon: Container, BottomSheet: Container,
    TextField: ({ value, onChangeText, testID, placeholder }: { value?: string; onChangeText?: (v: string) => void; testID?: string; placeholder?: string }) => ReactActual.createElement(Native.TextInput, { value, onChangeText, testID, placeholder }),
    Chip: ({ label }: { label: string }) => ReactActual.createElement(Native.Text, null, label),
    Segment: ({ options }: { options: readonly { value: string; label: string }[] }) => ReactActual.createElement(Native.View, null, options.map((option) => ReactActual.createElement(Native.Text, { key: option.value }, option.label))),
    ReadingScaleProvider: ({ children }: { children?: React.ReactNode }) => ReactActual.createElement(ReactActual.Fragment, null, children),
    Text: ({ children, testID }: { children?: React.ReactNode; testID?: string }) => ReactActual.createElement(Native.Text, { testID }, children),
    Dialog: ({ visible, title, message }: { visible?: boolean; title?: string; message?: string }) => visible ? ReactActual.createElement(Native.View, null, ReactActual.createElement(Native.Text, null, title), ReactActual.createElement(Native.Text, null, message)) : null,
    Snackbar: ({ message }: { message: string }) => ReactActual.createElement(Native.Text, null, message),
    Button: ({ label, testID, disabled, onPress }: { label: string; testID?: string; disabled?: boolean; onPress?: () => void }) => ReactActual.createElement(Native.Pressable, { testID, disabled, onPress, accessibilityState: { disabled } }, ReactActual.createElement(Native.Text, null, label)),
  };
});

const detail = {
  course: { id: 'c' }, module: { id: 'm', name: 'Modül' },
  lesson: { id: 'l', title: 'Ders', completionRule: 'view', type: 'reading', estimatedMinutes: null, objective: null },
  blocks: [], assets: [], progress: null, enrollment: { profileId: 'a', courseId: 'c' }, quiz: null,
  previousLesson: null, nextLesson: null,
};

test('successful completion keeps its status message without presenting XP', async () => {
  mockComplete.mockReset().mockResolvedValue(ok({ xpAwarded: 25 }));
  const catalog = { getLesson: jest.fn().mockResolvedValue(ok(detail)) };
  const learning = { completeLesson: mockComplete, markLessonStarted: jest.fn() };
  const query = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  const view = await render(
    <QueryClientProvider client={query}>
      <LessonScreen courseId="c" lessonId="l" catalogRepo={catalog as never} learningRepo={learning as never} lessonDetailOverride={detail as never} />
    </QueryClientProvider>,
  );

  await waitFor(() => expect(screen.getByTestId('lesson-complete-or-quiz-btn').props.accessibilityState.disabled).toBe(false));
  await fireEvent.press(screen.getByTestId('lesson-complete-or-quiz-btn'));
  await waitFor(() => expect(screen.getByText('Ders tamamlandı')).toBeTruthy());
  expect(screen.queryByText(/XP/i)).toBeNull();
  expect(mockComplete).toHaveBeenCalledTimes(1);
  await view.unmount();
  query.clear();
});
