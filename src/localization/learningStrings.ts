import type { AppLanguage } from './languageStore';

export interface LearningStrings {
  readonly start: string;
  readonly continue: string;
  readonly review: string;
  readonly completedCourse: string;
  readonly lessonsProgress: (completed: number, total: number) => string;
  readonly percent: (percent: number) => string;
  readonly cardAccessibility: (title: string, action: string, percent: number) => string;
}

const TR: LearningStrings = {
  start: 'Başla',
  continue: 'Devam Et',
  review: 'İncele',
  completedCourse: 'Kurs tamamlandı',
  lessonsProgress: (completed, total) => `${completed}/${total} ders`,
  percent: (percent) => `%${Math.round(percent)}`,
  cardAccessibility: (title, action, percent) => `${title}, ${action}, %${Math.round(percent)} tamamlandı`,
};

const EN: LearningStrings = {
  start: 'Start',
  continue: 'Continue',
  review: 'Review',
  completedCourse: 'Course completed',
  lessonsProgress: (completed, total) => `${completed}/${total} lessons`,
  percent: (percent) => `${Math.round(percent)}%`,
  cardAccessibility: (title, action, percent) => `${title}, ${action}, ${Math.round(percent)}% complete`,
};

export function getLearningStrings(language: AppLanguage): LearningStrings {
  return language === 'en' ? EN : TR;
}
