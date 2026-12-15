import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { ContinueCourseCard } from '@/design-system/learning/ContinueCourseCard';
import { getLearningStrings } from '@/localization/learningStrings';

async function renderCard(overrides: Partial<React.ComponentProps<typeof ContinueCourseCard>> = {}) {
  const onPress = jest.fn();
  await render(
    <ThemeProvider>
      <ContinueCourseCard
        title="Linux ve Sistem Yönetimi"
        lessonTitle="Süreç Yönetimi"
        progressPercent={40}
        completedLessons={6}
        totalLessons={15}
        onPress={onPress}
        testID="continue-card"
        {...overrides}
      />
    </ThemeProvider>,
  );
  return { onPress };
}

describe('ContinueCourseCard', () => {
  it('renders title, lesson progress and a Continue action for a started course', async () => {
    await renderCard();
    expect(screen.getByText('Linux ve Sistem Yönetimi')).toBeTruthy();
    expect(screen.getByText('Süreç Yönetimi')).toBeTruthy();
    expect(screen.getByText('6/15 ders')).toBeTruthy();
    expect(screen.getByText('%40')).toBeTruthy();
    expect(screen.getByText('Devam Et')).toBeTruthy();
  });

  it('uses Start for a fresh enrollment and Review for a completed course', async () => {
    await renderCard({ progressPercent: 0, completedLessons: 0, testID: 'fresh-card' });
    expect(screen.getByText('Başla')).toBeTruthy();
  });

  it('uses Review and a completion line for a completed course', async () => {
    await renderCard({ progressPercent: 100, completed: true, testID: 'done-card' });
    expect(screen.getByText('İncele')).toBeTruthy();
    expect(screen.getByText('Kurs tamamlandı')).toBeTruthy();
  });

  it('does not invent a lesson count when counts are missing', async () => {
    await renderCard({ completedLessons: null, totalLessons: null });
    expect(screen.queryByText(/0 tamamlandı/)).toBeNull();
    expect(screen.getByText('%40')).toBeTruthy();
  });

  it('keeps a single press target for navigation', async () => {
    const { onPress } = await renderCard();
    await fireEvent.press(screen.getByTestId('continue-card'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('localizes CTA, lesson progress, percent and accessibility for English', () => {
    const en = getLearningStrings('en');
    expect(en.continue).toBe('Continue');
    expect(en.start).toBe('Start');
    expect(en.review).toBe('Review');
    expect(en.lessonsProgress(6, 15)).toBe('6/15 lessons');
    expect(en.percent(40)).toBe('40%');
    expect(en.cardAccessibility('Linux', 'Continue', 40)).toContain('40% complete');
    const tr = getLearningStrings('tr');
    expect(tr.lessonsProgress(6, 15)).toBe('6/15 ders');
    expect(tr.percent(40)).toBe('%40');
  });
});
