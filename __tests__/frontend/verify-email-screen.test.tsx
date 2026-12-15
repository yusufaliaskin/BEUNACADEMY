import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { ok } from '@/contracts/errors';
import { VerifyEmailScreen } from '@/features/auth/ui/VerifyEmailScreen';
import type { AuthRepository } from '@/contracts/repositories';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: mockReplace, back: jest.fn() }) }));
jest.mock('@/providers/AppServicesProvider', () => ({ useOptionalAppServices: () => null }));

const resend = jest.fn();

test('explains the link flow and hides resend when the provider has no resend capability', async () => {
  const repo = {} as AuthRepository;
  const view = await render(<VerifyEmailScreen email="ogrenci@beun.edu.tr" authRepo={repo} />);
  expect(view.getByText(/E-postanı Doğrula/)).toBeTruthy();
  expect(view.getByText(/ogrenci@beun.edu.tr/)).toBeTruthy();
  expect(view.getByTestId('verify-local-note')).toBeTruthy();
  expect(view.queryByTestId('verify-resend-btn')).toBeNull();
});

test('resends the verification email and starts a cooldown', async () => {
  resend.mockReset().mockResolvedValue(ok(undefined));
  const repo = { resendVerificationEmail: resend } as unknown as AuthRepository;
  const view = await render(<VerifyEmailScreen email="ogrenci@beun.edu.tr" authRepo={repo} />);
  await fireEvent.press(view.getByTestId('verify-resend-btn'));
  await waitFor(() => expect(resend).toHaveBeenCalledWith('ogrenci@beun.edu.tr'));
  await waitFor(() => expect(view.getByText(/Doğrulama e-postası yeniden gönderildi/)).toBeTruthy());
  expect(view.getByText(/Tekrar gönder \(60 sn\)/)).toBeTruthy();
  await fireEvent.press(view.getByTestId('verify-back-to-login'));
  expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
});
