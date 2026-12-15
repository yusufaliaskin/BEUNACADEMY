import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react-native';
import { ok } from '@/contracts/errors';
import { CourseCompletionScreen } from '@/features/learning/ui/CourseCompletionScreen';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));
jest.mock('@/providers/AuthGateContext', () => ({
  useAuthGate: () => ({
    status: 'authenticated',
    isAuthenticated: true,
    session: { user: { id: 'student-a' } },
  }),
}));

const mockLearning = { getCourseCompletion: jest.fn() };
jest.mock('@/providers/AppServicesProvider', () => ({
  useOptionalAppServices: () => ({}),
}));

const pendingSummary = {
  courseId: 'course-1', courseTitle: 'Python Kursu', courseSlug: 'python', completed: false, completedAt: null,
  percent: 50, lessonsCompleted: 3, lessonsTotal: 6, quizzesPassed: 1, quizzesTotal: 3,
  projectsCompleted: 0, projectsTotal: 3, finalRequired: true,
  final: { id: 'final-1', title: 'Final', passPercent: 70, percent: null, passed: false },
  requirements: [
    { key: 'lessons', label: 'Zorunlu dersler', done: false, detail: '3/6 ders tamamlandı' },
    { key: 'final', label: 'Final değerlendirmesi: Final', done: false, detail: 'Henüz deneme yok' },
  ],
  nextCourse: null,
};

const completedSummary = {
  ...pendingSummary,
  completed: true,
  completedAt: '2026-12-01T10:00:00.000Z',
  percent: 100,
  lessonsCompleted: 6,
  quizzesPassed: 3,
  projectsCompleted: 3,
  final: { ...pendingSummary.final, percent: 90, passed: true },
  requirements: pendingSummary.requirements.map((requirement) => ({ ...requirement, done: true })),
  nextCourse: { id: 'course-2', slug: 'web', title: 'Web Kursu' },
};

function show() {
  const query = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={query}>
      <CourseCompletionScreen courseId="course-1" completionRepo={mockLearning as never} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockLearning.getCourseCompletion.mockReset();
});

test('shows the remaining requirements without faking completion', async () => {
  mockLearning.getCourseCompletion.mockResolvedValue(ok(pendingSummary));
  await show();
  await waitFor(() => expect(screen.getByTestId('course-completion-hero')).toBeTruthy());
  expect(screen.getByText(/2 gereksinim kaldı/)).toBeTruthy();
  expect(screen.getByTestId('completion-requirement-lessons')).toBeTruthy();
  // The screen reports "Bekliyor" in three honest places: the Final stat card plus the
  // badge of each of the two pending requirements. Scope the pending badges per card so
  // a silently demoted/duplicated requirement cannot hide inside a global count.
  expect(screen.getAllByText('Bekliyor')).toHaveLength(3);
  expect(
    within(screen.getByTestId('completion-requirement-lessons')).getByText('Bekliyor'),
  ).toBeTruthy();
  expect(
    within(screen.getByTestId('completion-requirement-final')).getByText('Bekliyor'),
  ).toBeTruthy();
  expect(screen.queryByText('Tamam')).toBeNull();
  expect(screen.queryByTestId('completion-next-course')).toBeNull();
});

test('celebrates a completed course with real summary and next suggestion', async () => {
  mockLearning.getCourseCompletion.mockResolvedValue(ok(completedSummary));
  await show();
  await waitFor(() => expect(screen.getByTestId('course-completion-hero')).toBeTruthy());
  expect(screen.getByText('Kurs Tamamlandı')).toBeTruthy();
  expect(screen.getByTestId('completion-next-course')).toBeTruthy();
  expect(screen.getByText('Web Kursu')).toBeTruthy();
  expect(screen.getAllByText('Tamam').length).toBe(2);
});
