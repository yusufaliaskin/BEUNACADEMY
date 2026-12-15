import React from 'react';
import { Pressable } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { VerifyEmailScreen } from '@/features/auth/ui/VerifyEmailScreen';
import { useSafeBack } from '@/design-system/navigation/useSafeBack';
import type { AuthRepository } from '@/contracts/repositories';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => false),
};

jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/providers/AppServicesProvider', () => ({ useOptionalAppServices: () => null }));

beforeEach(() => {
  mockRouter.push.mockReset();
  mockRouter.replace.mockReset();
  mockRouter.back.mockReset();
  mockRouter.canGoBack.mockReset().mockReturnValue(false);
});

test('falls back to the home route when the e-mail verification screen is opened as a fresh entry', async () => {
  const view = await render(
    <VerifyEmailScreen email="ogrenci@beun.edu.tr" authRepo={{} as AuthRepository} />,
  );
  await fireEvent.press(view.getByLabelText('Geri'));
  expect(mockRouter.back).not.toHaveBeenCalled();
  expect(mockRouter.replace).toHaveBeenCalledWith('/');
});

describe('useSafeBack', () => {
  function BackProbe({ fallback }: { fallback?: Parameters<typeof useSafeBack>[0] }) {
    const goBack = useSafeBack(fallback);
    return (
      <Pressable accessibilityRole="button" accessibilityLabel="Geri" onPress={goBack}>
        <React.Fragment />
      </Pressable>
    );
  }

  test('pops the history stack when a previous route exists', async () => {
    mockRouter.canGoBack.mockReturnValue(true);
    const view = await render(<BackProbe />);
    await fireEvent.press(view.getByLabelText('Geri'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  test('replaces to an explicit fallback route when there is no history', async () => {
    const view = await render(<BackProbe fallback="/(tabs)/explore" />);
    await fireEvent.press(view.getByLabelText('Geri'));
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/explore');
  });
});
