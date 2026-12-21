import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { QuizBuilder } from '@/features/studio/ui/QuizBuilder';
import { ok } from '@/contracts/errors';
import type { StudioAdminRepository } from '@/features/studio/data/studioAdminRepository';

function makeRepo(overrides: Partial<StudioAdminRepository> = {}): StudioAdminRepository {
  return {
    getQuizQuestions: jest.fn().mockResolvedValue(ok({ quiz: null, questions: [] })),
    saveQuizQuestions: jest.fn().mockResolvedValue(ok({ quizId: 'q1', questionCount: 1 })),
    listCourseFinals: jest.fn().mockResolvedValue(ok([])),
    getFinalEditor: jest.fn().mockResolvedValue(ok({ final: null, questions: [] })),
    saveFinal: jest.fn().mockResolvedValue(ok({ finalId: 'f1', questionCount: 1 })),
    setFinalPublished: jest.fn().mockResolvedValue(ok({ published: true })),
    ...overrides,
  } as unknown as StudioAdminRepository;
}

describe('QuizBuilder strict passing-score validation', () => {
  it.each(['', '-1', '101', '70.5', '50abc'])('rejects invalid quiz passPercent "%s" with inline error', async (invalid) => {
    const repo = makeRepo();
    await render(
      <ThemeProvider>
        <QuizBuilder repo={repo} lessonId="lesson-1" initialTitle="Quiz" onSaved={jest.fn()} />
      </ThemeProvider>,
    );

    const promptInput = await screen.findByLabelText('Soru metni');
    await fireEvent.changeText(promptInput, 'Soru 1?');
    const passInput = screen.getByLabelText('Geçme notu (%)');
    await fireEvent.changeText(passInput, invalid);
    await fireEvent.press(screen.getByText('Sınavı Kaydet'));

    expect(await screen.findByText('0 ile 100 arasında bir tam sayı girin.')).toBeTruthy();
    expect(repo.saveQuizQuestions).not.toHaveBeenCalled();
  });

  it.each(['0', '70', '100'])('accepts valid quiz passPercent "%s"', async (valid) => {
    const repo = makeRepo();
    const onSaved = jest.fn();
    await render(
      <ThemeProvider>
        <QuizBuilder repo={repo} lessonId="lesson-1" initialTitle="Quiz" onSaved={onSaved} />
      </ThemeProvider>,
    );

    const promptInput = await screen.findByLabelText('Soru metni');
    await fireEvent.changeText(promptInput, 'Soru 1?');
    await fireEvent.changeText(screen.getByLabelText('Geçme notu (%)'), valid);
    await fireEvent.press(screen.getByText('Sınavı Kaydet'));

    await waitFor(() => {
      expect(repo.saveQuizQuestions).toHaveBeenCalledWith(
        expect.objectContaining({ passPercent: Number(valid) }),
      );
    });
  });

  it.each(['', '-1', '101', '70.5', '50abc'])('rejects invalid final passPercent "%s" without saving', async (invalid) => {
    const repo = makeRepo();
    await render(
      <ThemeProvider>
        <QuizBuilder repo={repo} mode="final" courseId="course-1" initialTitle="Final" onSaved={jest.fn()} />
      </ThemeProvider>,
    );

    const promptInput = await screen.findByLabelText('Soru metni');
    await fireEvent.changeText(promptInput, 'Final soru 1?');
    await fireEvent.changeText(screen.getByLabelText('Geçme notu (%)'), invalid);
    await fireEvent.press(screen.getByText('Finali Kaydet'));

    expect(await screen.findByText('0 ile 100 arasında bir tam sayı girin.')).toBeTruthy();
    expect(repo.saveFinal).not.toHaveBeenCalled();
  });
});
