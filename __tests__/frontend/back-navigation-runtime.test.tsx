import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render } from '@testing-library/react-native';
import { TR_STRINGS } from '@/localization';
import { AboutScreen } from '@/features/settings/ui/AboutScreen';
import { ContentReviewScreen } from '@/features/studio/ui/ContentReviewScreen';
import { EditProfileScreen } from '@/features/profile/ui/EditProfileScreen';
import { NotificationsScreen } from '@/features/notifications/ui/NotificationsScreen';
import { QuizPracticeScreen } from '@/features/assessment/ui/QuizPracticeScreen';
import { RegisterScreen } from '@/features/auth/ui/RegisterScreen';
import { CurriculumScreen } from '@/features/courses/ui/CurriculumScreen';
import { ProjectListScreen } from '@/features/learning/ui/ProjectListScreen';
import type { Href } from 'expo-router';
import type { AuthRepository } from '@/contracts/repositories';

/**
 * Runtime proof for the `safeBack` migration.
 *
 * `back-navigation-guard.test.ts` only proves the call sites use the primitive. This matrix proves
 * the primitive actually behaves per screen: one representative migrated screen per distinct
 * fallback parent, mounted with EMPTY navigation history (the cold-entry condition a deep link,
 * push tap or fresh browser URL produces), asserting the back affordance replaces to that screen's
 * intended parent and never pops an empty stack; then with history, asserting it pops and does not
 * replace.
 *
 * Hosted data is mocked at the hook boundary, the same way `auth-required-actions.test.tsx` and
 * `f5-personal-auth.test.tsx` do it, because these screens fetch through Supabase repositories.
 * Every screen chosen renders its back affordance on a branch that needs no server response.
 */

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => false),
};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
  usePathname: () => '/',
  useNavigation: () => ({
    addListener: () => () => undefined,
    dispatch: jest.fn(),
    setOptions: jest.fn(),
    isFocused: () => true,
  }),
}));

jest.mock('@/providers/AppServicesProvider', () => ({ useOptionalAppServices: () => null }));
jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({
    session: null,
    status: 'unauthenticated',
    setSessionState: jest.fn(),
    setRestoreError: jest.fn(),
  }),
}));
jest.mock('@/hooks/useOnlineStatus', () => ({ useOnlineStatus: () => true }));
jest.mock('@/features/learning/hooks/useAccountQueryScope', () => ({
  usePersonalAccountScope: () => ({
    accountId: null,
    isBootstrapping: false,
    canAccessPersonalData: false,
    isOfflineCached: false,
  }),
  usePersonalQueryEnabled: () => false,
}));
jest.mock('@/features/legal/data/legalRepository', () => ({ listPublishedLegalDocuments: async () => [] }));
jest.mock('@/features/notifications/data/announcementsRepository', () => ({ listAnnouncements: async () => [] }));
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useSignUp: () => ({ mutate: jest.fn(), mutateAsync: jest.fn(), isPending: false, error: null }),
  useResetPassword: () => ({ mutate: jest.fn(), isPending: false, error: null }),
  useSignOut: () => ({ mutate: jest.fn(), isPending: false }),
}));

beforeEach(() => {
  mockRouter.push.mockReset();
  mockRouter.replace.mockReset();
  mockRouter.back.mockReset();
  mockRouter.canGoBack.mockReset();
});

async function renderCold(ui: React.ReactElement, canGoBack: boolean) {
  mockRouter.canGoBack.mockReturnValue(canGoBack);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

// TanStack Query batches store notifications on a macrotask. Awaiting a 0ms
// macrotask inside act lets any pending query notification settle before the
// test ends instead of firing (unwrapped) after assertions.
async function flushQueryNotifications() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const noopRepo = {} as AuthRepository;

/** One migrated screen per distinct fallback parent chosen in the V13-A01-3 migration. */
const MATRIX: readonly {
  name: string;
  fallback: Href;
  element: React.ReactElement;
}[] = [
  { name: 'AboutScreen (/settings child)', fallback: '/settings', element: <AboutScreen /> },
  {
    name: 'ContentReviewScreen (/studio child)',
    fallback: '/studio',
    element: <ContentReviewScreen repo={noopRepo as never} />,
  },
  { name: 'EditProfileScreen (/profile child)', fallback: '/profile', element: <EditProfileScreen /> },
  {
    name: 'NotificationsScreen (/(tabs)/home child)',
    fallback: '/(tabs)/home',
    element: <NotificationsScreen notificationRepo={{ listNotifications: jest.fn() } as never} />,
  },
  {
    name: 'QuizPracticeScreen (/quiz-history child)',
    fallback: '/quiz-history',
    element: <QuizPracticeScreen quizId="quiz-1" attemptId="attempt-1" />,
  },
  {
    name: 'RegisterScreen (/(auth)/login child)',
    fallback: '/(auth)/login',
    element: <RegisterScreen authRepo={noopRepo} accessPolicyMode="open" />,
  },
  {
    name: 'CurriculumScreen (course-scoped child)',
    fallback: { pathname: '/course/[id]', params: { id: 'course-beun-cybersec-101' } },
    element: <CurriculumScreen courseId="course-beun-cybersec-101" />,
  },
  {
    name: 'ProjectListScreen (course-scoped child)',
    fallback: { pathname: '/course/[id]', params: { id: 'course-beun-cybersec-101' } },
    element: <ProjectListScreen courseId="course-beun-cybersec-101" />,
  },
];

describe.each(MATRIX)('cold entry back affordance: $name', ({ fallback, element }) => {
  test('replaces to the intended parent and never pops an empty stack', async () => {
    const view = await renderCold(element, false);
    await fireEvent.press(view.getByLabelText(TR_STRINGS.common.back));
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith(fallback);
    await flushQueryNotifications();
  });

  test('pops the real history instead of replacing when a previous route exists', async () => {
    const view = await renderCold(element, true);
    await fireEvent.press(view.getByLabelText(TR_STRINGS.common.back));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await flushQueryNotifications();
  });
});
