import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/data/supabase/database.types';
import { SupabaseAssessmentExtrasRepository } from '@/features/assessment/data/supabaseAssessmentExtrasRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';

function makeClient(rpcImpl: (fn: string, args: Record<string, unknown>) => unknown) {
  const rpc = jest.fn(async (fn: string, args: Record<string, unknown>) => rpcImpl(fn, args));
  return {
    client: {
      auth: {
        getSession: jest.fn(async () => ({ data: { session: { user: { id: 'user-a' } } }, error: null })),
      },
      rpc,
    } as unknown as SupabaseClient<Database>,
    rpc,
  };
}

function scopeFor(userId: string | null = 'user-a') {
  const scope = new AccountScopeManager();
  if (userId) scope.transitionAccount(userId);
  return scope;
}

describe('SupabaseAssessmentExtrasRepository', () => {
  it('starts practice with the source attempt and maps questions without answer keys', async () => {
    const { client, rpc } = makeClient((fn) => {
      expect(fn).toBe('api_practice_start');
      return {
        data: {
          attemptId: 'practice-1',
          quizId: 'quiz-1',
          questions: [
            {
              id: 'q1', type: 'single', prompt: 'Soru', payload: {}, points: 10, position: 1,
              options: [{ id: 'o1', label: 'A', position: 1 }, { id: 'o2', label: 'B', position: 2 }],
            },
          ],
        },
        error: null,
      };
    });
    const repo = new SupabaseAssessmentExtrasRepository({ client, accountScope: scopeFor() });

    const res = await repo.startPractice({
      quizId: 'quiz-1' as never,
      sourceAttemptId: 'graded-1',
      clientAttemptId: 'practice-client-1',
    });

    expect(rpc).toHaveBeenCalledWith('api_practice_start', {
      p_quiz: 'quiz-1',
      p_source_attempt: 'graded-1',
      p_client_attempt: 'practice-client-1',
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.attemptId).toBe('practice-1');
      expect(res.data.questions).toHaveLength(1);
      expect(JSON.stringify(res.data)).not.toContain('isCorrect');
    }
  });

  it('submits practice and returns only subset grading, no XP or lesson fields', async () => {
    const { client } = makeClient((fn, args) => {
      expect(fn).toBe('api_practice_submit');
      expect(args.p_attempt).toBe('practice-1');
      return {
        data: {
          attemptId: 'practice-1', status: 'completed', score: 10, maxScore: 20, percent: 50,
          review: [{ questionId: 'q1', points: 20, pointsAwarded: 10, isCorrect: false, explanation: 'Tekrar bak.' }],
        },
        error: null,
      };
    });
    const repo = new SupabaseAssessmentExtrasRepository({ client, accountScope: scopeFor() });

    const res = await repo.submitPractice({
      attemptId: 'practice-1',
      answers: { q1: { type: 'single', selectedOptionId: 'o2' } },
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.percent).toBe(50);
      expect(res.data.outcomes[0]).toMatchObject({ questionId: 'q1', correct: false, pointsAwarded: 10, maxPoints: 20 });
      expect(res.data).not.toHaveProperty('xpAwarded');
      expect(res.data).not.toHaveProperty('lessonCompleted');
    }
  });

  it('maps canonical final answers to the shared submission shape', async () => {
    const { client, rpc } = makeClient((fn) => {
      if (fn !== 'api_final_submit') throw new Error(`unexpected rpc ${fn}`);
      return {
        data: { attemptId: 'a1', finalId: 'f1', score: 10, maxScore: 10, percent: 100, passPercent: 70, passed: true, review: [] },
        error: null,
      };
    });
    const repo = new SupabaseAssessmentExtrasRepository({ client, accountScope: scopeFor() });
    await repo.submitFinal({
      attemptId: 'a1',
      answers: {
        q1: { type: 'single', selectedOptionId: 'o1' },
        q2: { type: 'multiple', selectedOptionIds: ['o2', 'o3'] },
        q3: { type: 'fill', text: 'cevap' },
      },
    });
    const call = rpc.mock.calls.find((entry) => entry[0] === 'api_final_submit');
    expect(call?.[1]?.p_answers).toEqual({
      q1: { optionId: 'o1' },
      q2: { optionIds: ['o2', 'o3'] },
      q3: { text: 'cevap' },
    });
  });

  it('maps final intro/start/submit and reports completion policy state', async () => {
    const { client } = makeClient((fn) => {
      if (fn === 'api_final_intro') {
        return { data: { id: 'final-1', courseId: 'course-1', title: 'Final', version: 2, passPercent: 70, questionCount: 2, lastAttempt: { percent: 50, passed: false, completedAt: '2026-12-02T10:00:00Z' } }, error: null };
      }
      if (fn === 'api_final_start') {
        return { data: { attemptId: 'final-attempt-1', finalId: 'final-1', questions: [{ id: 'fq1', type: 'boolean', prompt: 'D/Y', payload: {}, points: 10, position: 1, options: [{ id: 'o1', label: 'Doğru', position: 1 }] }] }, error: null };
      }
      if (fn === 'api_final_submit') {
        return { data: { attemptId: 'final-attempt-1', finalId: 'final-1', courseId: 'course-1', title: 'Final', score: 10, maxScore: 10, percent: 100, passPercent: 70, passed: true, completedAt: '2026-12-02T11:00:00Z', review: [{ questionId: 'fq1', points: 10, pointsAwarded: 10, isCorrect: true }] }, error: null };
      }
      if (fn === 'api_course_completion') {
        return { data: { completed: false, lessons: 3, completedLessons: 2, quizzes: 1, passedQuizzes: 1, minQuizPercent: 70, requiresProjects: false, projectsRequired: 0, projectsCompleted: 0, requiresFinal: true, finalPassed: false }, error: null };
      }
      throw new Error(`unexpected rpc ${fn}`);
    });
    const repo = new SupabaseAssessmentExtrasRepository({ client, accountScope: scopeFor() });

    const intro = await repo.finalIntro('course-1' as never);
    expect(intro.ok && intro.data.version).toBe(2);
    expect(intro.ok && intro.data.lastAttempt?.passed).toBe(false);

    const started = await repo.startFinal({ courseId: 'course-1' as never, clientAttemptId: 'final-client-1' });
    expect(started.ok && started.data.questions).toHaveLength(1);

    const submitted = await repo.submitFinal({ attemptId: 'final-attempt-1', answers: {} });
    expect(submitted.ok && submitted.data.passed).toBe(true);
    expect(submitted.ok && submitted.data.outcomes[0]?.correct).toBe(true);

    const completion = await repo.courseCompletion('course-1' as never);
    expect(completion.ok && completion.data).toMatchObject({
      completed: false, requiresFinal: true, finalPassed: false, completedLessons: 2,
    });
  });

  it('requires a session and maps enrollment failures honestly', async () => {
    const { client } = makeClient(() => ({ data: null, error: { message: 'ENROLLMENT_REQUIRED' } }));
    const repo = new SupabaseAssessmentExtrasRepository({ client, accountScope: scopeFor() });
    const enrollRes = await repo.finalIntro('course-1' as never);
    expect(enrollRes.ok).toBe(false);
    if (!enrollRes.ok) expect(enrollRes.error.code).toBe('FORBIDDEN');

    const anon = {
      auth: { getSession: jest.fn(async () => ({ data: { session: null }, error: null })) },
      rpc: jest.fn(),
    } as unknown as SupabaseClient<Database>;
    const anonRepo = new SupabaseAssessmentExtrasRepository({ client: anon, accountScope: scopeFor(null) });
    const anonRes = await anonRepo.courseCompletion('course-1' as never);
    expect(anonRes.ok).toBe(false);
    if (!anonRes.ok) expect(anonRes.error.code).toBe('AUTH_REQUIRED');
  });
});
