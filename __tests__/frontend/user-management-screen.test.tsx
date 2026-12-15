import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppError, err, ok } from '@/contracts/errors';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { UserManagementScreen } from '@/features/studio/ui/UserManagementScreen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({
    session: { user: { id: 'admin-1', email: 'admin@beun.edu.tr', providers: ['email'] } },
  }),
}));

function makeUser(id: string, role: 'user' | 'instructor' | 'admin' = 'user') {
  return {
    id,
    email: `${id}@beun.edu.tr`,
    firstName: 'Ali',
    lastName: id,
    displayName: `Ali ${id}`,
    role,
    accountStatus: 'active' as const,
    enrollmentCount: 2,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

function renderScreen(repo: unknown) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, right: 0, bottom: 0, left: 0 },
        }}
      >
        <ThemeProvider initialPreference="light" initialReduceMotion>
          <UserManagementScreen repo={repo as never} />
        </ThemeProvider>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

describe('UserManagementScreen (A01-NEW-03, A01-NEW-04, A01-NEW-05)', () => {
  it('A01-NEW-03 renders accessible detail error and retry inside sheet when getUserDetail fails', async () => {
    const getUserDetail = jest
      .fn()
      .mockResolvedValueOnce(err(new AppError({ code: 'NETWORK', messageKey: 'net', safeMessage: 'Detay alınamadı.', retryable: true })))
      .mockResolvedValueOnce(ok({
        enrollments: 3, completedLessons: 5, quizAttempts: 2, finalAttempts: 1,
        ownedCourses: 0, assignedCourses: 0, lastSignInAt: null,
      }));
    const repo = {
      listUsers: jest.fn().mockResolvedValue(ok([makeUser('u1')])),
      getUserDetail,
      setAccountStatus: jest.fn(),
      promoteInstructor: jest.fn(),
      revokeInstructor: jest.fn(),
    };

    await renderScreen(repo);
    await fireEvent.press(await waitFor(() => screen.getByTestId('admin-user-row-u1')));

    await waitFor(() => expect(screen.getByText('Detay alınamadı.')).toBeTruthy());
    expect(screen.getByText('Detay alınamadı.').props.accessibilityRole).toBe('alert');

    await fireEvent.press(screen.getByTestId('admin-user-detail-retry'));
    await waitFor(() => expect(screen.getByText('Tamamlanan ders')).toBeTruthy());
    expect(getUserDetail).toHaveBeenCalledTimes(2);
  });

  it('A01-NEW-04 keeps loaded page 1 rows visible when next-page fetch fails and offers retry', async () => {
    const page1 = Array.from({ length: 50 }, (_, i) => makeUser(`u${i + 1}`));
    const listUsers = jest
      .fn()
      .mockResolvedValueOnce(ok(page1))
      .mockResolvedValueOnce(err(new AppError({ code: 'NETWORK', messageKey: 'net', safeMessage: 'Sonraki sayfa yüklenemedi.', retryable: true })))
      .mockResolvedValueOnce(ok([makeUser('u51')]));
    const repo = {
      listUsers,
      getUserDetail: jest.fn().mockResolvedValue(ok({
        enrollments: 1, completedLessons: 1, quizAttempts: 0, finalAttempts: 0,
        ownedCourses: 0, assignedCourses: 0, lastSignInAt: null,
      })),
      setAccountStatus: jest.fn(),
      promoteInstructor: jest.fn(),
      revokeInstructor: jest.fn(),
    };

    await renderScreen(repo);
    await waitFor(() => expect(screen.getByTestId('admin-user-row-u1')).toBeTruthy());
    await fireEvent.press(screen.getByText('Daha fazla yükle'));

    await waitFor(() => expect(screen.getByText('Sonraki sayfa yüklenemedi.')).toBeTruthy());
    expect(screen.getByTestId('admin-user-row-u1')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('admin-users-next-page-retry'));
    await waitFor(() => expect(screen.getByTestId('admin-user-row-u51')).toBeTruthy());
  });

  it('A01-NEW-05 updates selected user role immediately after promoteInstructor succeeds', async () => {
    const repo = {
      listUsers: jest.fn().mockResolvedValue(ok([makeUser('u1', 'user')])),
      getUserDetail: jest.fn().mockResolvedValue(ok({
        enrollments: 1, completedLessons: 1, quizAttempts: 0, finalAttempts: 0,
        ownedCourses: 0, assignedCourses: 0, lastSignInAt: null,
      })),
      setAccountStatus: jest.fn(),
      promoteInstructor: jest.fn().mockResolvedValue(ok('promoted')),
      revokeInstructor: jest.fn(),
    };

    await renderScreen(repo);
    await fireEvent.press(await waitFor(() => screen.getByTestId('admin-user-row-u1')));
    await fireEvent.press(screen.getByText('Eğitmen Yetkisi Ver'));

    await waitFor(() => expect(screen.getByText('Yetkiyi Kaldır')).toBeTruthy());
  });
});
