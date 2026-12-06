import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { ContinueCourseCard } from '@/design-system/learning/ContinueCourseCard';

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

  it('uses Review for a completed course', async () => {
    await renderCard({ progressPercent: 100, completed: true, testID: 'done-card' });
    expect(screen.getByText('İncele')).toBeTruthy();
  });

  it('keeps a single press target for navigation', async () => {
    const { onPress } = await renderCard();
    fireEvent.press(screen.getByTestId('continue-card'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
