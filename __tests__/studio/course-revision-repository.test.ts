import { CourseRevisionRepository } from '@/features/studio/data/courseRevisionRepository';
import { AccountScopeManager } from '@/services/auth/accountScope';
import { getSupabaseClient } from '@/services/supabase/client';

jest.mock('@/services/supabase/client', () => ({ getSupabaseClient: jest.fn() }));

const response = {
  courseId: 'course-1',
  revision: 3,
  status: 'draft',
  updatedAt: '2026-12-09T08:00:00Z',
  snapshot: {
    course: { id: 'course-1', title: 'Original title' },
    modules: [],
    lessons: [],
    blocks: [],
    quizzes: [{ id: 'quiz-1' }],
    finals: [{ id: 'final-1', title: 'Final', published: true }],
    projects: [{ id: 'project-1', slug: 'project-1', title: 'Project' }],
  },
};

function setup() {
  const scope = new AccountScopeManager();
  scope.transitionAccount('account-1');
  const abortSignal = jest.fn().mockResolvedValue({ data: response, error: null });
  const rpc = jest.fn().mockReturnValue({ abortSignal });
  jest.mocked(getSupabaseClient).mockReturnValue({
    ok: true, data: { rpc } as unknown as Extract<ReturnType<typeof getSupabaseClient>, { ok: true }>['data'],
  });
  return { repo: new CourseRevisionRepository('account-1', scope), scope, rpc, abortSignal };
}

it('preserves other curriculum collections and passes the selected draft version when saving', async () => {
  const { repo, rpc } = setup();
  const draft = await repo.openDraft('course-1');
  const snapshot = { ...draft.snapshot, course: { ...draft.snapshot.course, title: 'Revised title' } };
  await repo.save(draft, snapshot);
  expect(rpc).toHaveBeenLastCalledWith('api_save_course_revision_draft', expect.objectContaining({
    p_course_id: 'course-1', p_revision: 3, p_expected_updated_at: response.updatedAt,
    p_snapshot: expect.objectContaining({
      quizzes: [expect.objectContaining({ id: 'quiz-1', question_count: 0 })],
      finals: [expect.objectContaining({ id: 'final-1', pass_percent: 70 })],
      projects: [expect.objectContaining({ id: 'project-1', requirements_json: [] })],
      finalQuestions: [], finalOptions: [], assets: [],
    }),
  }));
});

it('maps learner-data protected removals to a safe, actionable message', async () => {
  const { repo, abortSignal } = setup();
  const draft = await repo.openDraft('course-1');
  abortSignal.mockResolvedValueOnce({
    data: null,
    error: { code: '22023', message: 'revision_removes_learner_data: "Lesson" dersinde öğrenci verisi var' },
  });
  await expect(repo.publish(draft)).rejects.toMatchObject({
    code: 'VALIDATION', safeMessage: expect.stringContaining('Öğrenci ilerlemesi'),
  });
});

it('rejects a response that arrives after the active account changes', async () => {
  const { repo, scope, abortSignal } = setup();
  abortSignal.mockImplementationOnce(async () => {
    scope.transitionAccount('account-2');
    return { data: response, error: null };
  });
  await expect(repo.openDraft('course-1')).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
});

describe('pass_percent 0..100 integer validation in revision snapshots', () => {
  it.each([0, 70, 100])('accepts valid integer pass_percent=%p for quizzes and finals', async (passPercent) => {
    const { repo, abortSignal } = setup();
    abortSignal.mockResolvedValueOnce({
      data: {
        ...response,
        snapshot: {
          ...response.snapshot,
          quizzes: [{ id: 'quiz-1', pass_percent: passPercent }],
          finals: [{ id: 'final-1', title: 'Final', published: true, pass_percent: passPercent }],
        },
      },
      error: null,
    });
    const draft = await repo.openDraft('course-1');
    expect(draft.snapshot.quizzes[0]?.pass_percent).toBe(passPercent);
    expect(draft.snapshot.finals[0]?.pass_percent).toBe(passPercent);
  });

  it.each([-1, 101, 70.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects invalid quiz pass_percent=%p',
    async (passPercent) => {
      const { repo, abortSignal } = setup();
      abortSignal.mockResolvedValueOnce({
        data: {
          ...response,
          snapshot: {
            ...response.snapshot,
            quizzes: [{ id: 'quiz-1', pass_percent: passPercent }],
          },
        },
        error: null,
      });
      await expect(repo.openDraft('course-1')).rejects.toThrow();
    },
  );

  it.each([-1, 101, 70.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects invalid final pass_percent=%p',
    async (passPercent) => {
      const { repo, abortSignal } = setup();
      abortSignal.mockResolvedValueOnce({
        data: {
          ...response,
          snapshot: {
            ...response.snapshot,
            finals: [{ id: 'final-1', title: 'Final', published: true, pass_percent: passPercent }],
          },
        },
        error: null,
      });
      await expect(repo.openDraft('course-1')).rejects.toThrow();
    },
  );
});
