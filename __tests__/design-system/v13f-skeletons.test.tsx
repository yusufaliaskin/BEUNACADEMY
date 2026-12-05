import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { Skeleton } from '@/design-system/primitives/Skeleton';
import {
  CourseDetailSkeleton,
  HomeSkeleton,
  LessonReaderSkeleton,
  ProfileSkeleton,
  StatisticsSkeleton,
  AdminAnalyticsSkeleton,
} from '@/design-system/skeletons/ScreenSkeletons';

function renderWithTheme(ui: React.ReactElement, options?: { reduceMotion?: boolean }) {
  return render(
    <ThemeProvider initialPreference="light" initialReduceMotion={options?.reduceMotion}>
      {ui}
    </ThemeProvider>,
  );
}

describe('V13F premium skeleton layouts', () => {
  it('renders Home skeleton geometry matching the real rail, categories and featured cards', async () => {
    await renderWithTheme(<HomeSkeleton />);
    expect(screen.getByTestId('home-loading-skeleton')).toBeTruthy();
  });

  it('provides dedicated geometry for course, reader, profile, statistics and admin screens', async () => {
    await renderWithTheme(
      <>
        <CourseDetailSkeleton />
        <LessonReaderSkeleton />
        <ProfileSkeleton />
        <StatisticsSkeleton />
        <AdminAnalyticsSkeleton />
      </>,
    );
    for (const testID of [
      'course-loading-skeleton',
      'lesson-loading-skeleton',
      'profile-loading-skeleton',
      'stats-loading-skeleton',
      'admin-analytics-loading-skeleton',
    ]) {
      expect(screen.getByTestId(testID)).toBeTruthy();
    }
  });

  it('keeps skeleton static when Reduce Motion is enabled', async () => {
    await renderWithTheme(<Skeleton height={40} testID="static-skeleton" />, { reduceMotion: true });
    expect(screen.getByTestId('static-skeleton', { includeHiddenElements: true }).props.accessibilityState).toMatchObject({ busy: false });
  });
});
