import React from 'react';
import { Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { AuthLayout } from '@/features/auth/ui/AuthLayout';

describe('AuthLayout', () => {
  it('does not reserve or render a back control on Login', async () => {
    await render(
      <AuthLayout title="Giriş Yap" testID="login-layout">
        <Text>form</Text>
      </AuthLayout>,
    );
    expect(screen.queryByLabelText('Geri')).toBeNull();
    expect(screen.getByText('Giriş Yap')).toBeTruthy();
  });

  it('renders a real back control for Register', async () => {
    const onBack = jest.fn();
    await render(
      <AuthLayout title="Hesap Oluştur" showBack onBack={onBack} testID="register-layout">
        <Text>form</Text>
      </AuthLayout>,
    );
    expect(screen.getByLabelText('Geri')).toBeTruthy();
  });

  it('keeps a single title and balanced header slots', async () => {
    await render(
      <AuthLayout title="Parolamı Sıfırla" subtitle="E-posta adresinizi girin." testID="reset-layout">
        <Text>form</Text>
      </AuthLayout>,
    );
    expect(screen.getAllByText('Parolamı Sıfırla')).toHaveLength(1);
    expect(screen.getByText('E-posta adresinizi girin.')).toBeTruthy();
  });
});
