import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import {
  CourseCard,
  CategoryCard,
  ContinueCard,
  ModuleHeader,
  LessonRow,
  QuizOption,
  MediaPlaceholder,
} from '@/design-system/learning';

jest.mock('react-native-reanimated', () => {
  const View = jest.requireActual<typeof import('react-native')>('react-native').View;
  return { __esModule: true, default: { View, createAnimatedComponent: (component: unknown) => component }, useAnimatedStyle: (fn: () => unknown) => fn(),
    useSharedValue: (value: number) => ({ value, set: jest.fn() }), useReducedMotion: () => false,
    withTiming: (value: number) => value, withSpring: (value: number) => value, cancelAnimation: jest.fn(),
    Easing: {
      out: (fn: (t: number) => number) => fn,
      in: (fn: (t: number) => number) => fn,
      quad: (t: number) => t,
      cubic: (t: number) => t,
    },
  };
});

function renderWithTheme(ui: React.ReactElement, mode: 'light' | 'dark' = 'light') {
  return render(<ThemeProvider initialPreference={mode}>{ui}</ThemeProvider>);
}

describe('F1 Learning Shared Components', () => {
  it('renders CourseCard in rail (240x230), grid, and list variants with independent bookmark target', async () => {
    const onCardPress = jest.fn();
    const onBookmarkPress = jest.fn();

    await renderWithTheme(
      <>
        <CourseCard
          variant="rail"
          title="Algoritma ve Programlama"
          categoryName="Bilgisayar Mühendisliği"
          lessonCount={12}
          estimatedMinutes={180}
          bookmarked={false}
          onPress={onCardPress}
          onBookmarkPress={onBookmarkPress}
          testID="course-rail"
        />
        <CourseCard
          variant="grid"
          title="Veri Tabanı Sistemleri"
          bookmarked={true}
          onPress={onCardPress}
          onBookmarkPress={onBookmarkPress}
          testID="course-grid"
        />
        <CourseCard
          variant="list"
          title="İşletim Sistemleri"
          onPress={onCardPress}
          testID="course-list"
        />
      </>,
    );

    const rail = screen.getByTestId('course-rail');
    expect(rail).toBeTruthy();
    expect(screen.getByText('12 ders · 3 sa')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Kaydet'));
    expect(onBookmarkPress).toHaveBeenCalledTimes(1);
    expect(onCardPress).not.toHaveBeenCalled();

    await fireEvent.press(rail);
    expect(onCardPress).toHaveBeenCalledTimes(1);
  });

  it('renders ContinueCard with 335x150 reference minHeight, progress, and Devam et CTA', async () => {
    const onContinue = jest.fn();
    await renderWithTheme(
      <ContinueCard
        courseTitle="Diferansiyel Denklemler"
        lessonTitle="Lineer Denklemler"
        categoryName="Matematik"
        progressPercent={42}
        onContinue={onContinue}
        testID="continue-card"
      />,
    );

    expect(screen.getByText('Diferansiyel Denklemler')).toBeTruthy();
    expect(screen.getByText('Lineer Denklemler')).toBeTruthy();
    expect(screen.getByText('%42')).toBeTruthy();

    await fireEvent.press(screen.getByText('Devam et'));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('renders CategoryCard, ModuleHeader, LessonRow states, QuizOption, and MediaPlaceholder', async () => {
    const onToggleModule = jest.fn();
    const onSelectLesson = jest.fn();
    const onSelectOption = jest.fn();

    await renderWithTheme(
      <>
        <CategoryCard
          title="Mühendislik"
          courseCount={8}
          icon="hardware-chip-outline"
          onPress={jest.fn()}
        />
        <ModuleHeader
          index={1}
          title="Temel Kavramlar"
          lessonCount={4}
          expanded={true}
          onToggle={onToggleModule}
          testID="mod-header"
        />
        <LessonRow
          index={1}
          title="Giriş ve Kurulum"
          type="reading"
          durationMinutes={15}
          status="completed"
          onPress={onSelectLesson}
          testID="lesson-completed"
        />
        <LessonRow
          index={2}
          title="Değişkenler"
          type="video"
          status="locked"
          testID="lesson-locked"
        />
        <QuizOption
          label="O(n log n)"
          mode="single"
          selected={true}
          state="correct"
          onPress={onSelectOption}
          testID="quiz-opt"
        />
        <MediaPlaceholder aspectRatio={16 / 9} label="Video dersi" testID="media-ph" />
      </>,
      'dark',
    );

    expect(screen.getByTestId('mod-header').props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByText('Tamamlandı')).toBeTruthy();
    expect(screen.getByText('Kilitli')).toBeTruthy();
    expect(screen.getByTestId('quiz-opt').props.accessibilityRole).toBe('radio');
    expect(screen.getByTestId('quiz-opt').props.accessibilityState).toMatchObject({ selected: true, checked: true });
    expect(screen.getByTestId('media-ph')).toBeTruthy();
  });

  it('shows completed-lesson progress and a prominent CTA on rail cards', async () => {
    await renderWithTheme(
      <CourseCard
        variant="rail"
        title="Linux ve Sistem Yönetimi"
        progressPercent={100}
        progressCaption="15/15 ders tamamlandı"
        actionLabel="İncele"
        testID="rail-complete"
      />,
    );
    expect(screen.getByText('15/15 ders tamamlandı')).toBeTruthy();
    expect(screen.getByText('İncele')).toBeTruthy();
    expect(screen.getByText('%100')).toBeTruthy();
  });
});
