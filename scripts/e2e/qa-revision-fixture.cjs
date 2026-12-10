'use strict';

function createRevisionFixture(courseId) {
  let clock = 0;
  const live = { course: { id: courseId, title: 'Published curriculum' },
    modules: [{ id: 'module-fixture', position: 1, name: 'Module' }],
    lessons: [{ id: 'lesson-fixture', position: 1, module_id: 'module-fixture', title: 'Lesson' }],
    blocks: [] };
  let draft = null;
  const move = (patch) => {
    clock += 1;
    draft = { ...draft, ...patch, updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, clock)).toISOString() };
    return { status: 200, json: draft };
  };
  const fixture = (rpc, input, role) => {
    if (rpc === 'api_list_course_revision_reviews') {
      const queue = draft && ['submitted', 'approved'].includes(draft.status) ? [{
        courseId, revision: draft.revision, status: draft.status, updatedAt: draft.updatedAt,
        title: draft.snapshot.course.title,
      }] : [];
      return { status: 200, json: queue };
    }
    if (input.p_course_id !== courseId) return null;
    if (rpc === 'api_get_or_create_course_revision_draft') {
      if (draft) return { status: 200, json: draft };
      return move({ courseId, revision: 2, status: 'draft', snapshot: structuredClone(live), live: structuredClone(live) });
    }
    if (!draft || input.p_revision !== draft.revision) return null;
    if (rpc === 'api_get_course_revision') return { status: 200, json: draft };
    if (input.p_expected_updated_at !== draft.updatedAt) return { status: 409, json: { code: '40001' } };
    if (rpc === 'api_save_course_revision_draft' && draft.status === 'draft') return move({ snapshot: input.p_snapshot });
    if (rpc === 'api_submit_course_revision_draft' && draft.status === 'draft') return move({ status: 'submitted' });
    if (rpc === 'api_review_course_revision' && role === 'admin' && draft.status === 'submitted') {
      return move({ status: input.p_decision === 'approve' ? 'approved' : 'changes_requested', reviewNote: input.p_note });
    }
    if (rpc === 'api_publish_course_revision' && role === 'admin' && draft.status === 'approved') return move({ status: 'published' });
    return { status: 403, json: { code: '42501' } };
  };
  fixture.hasSavedLesson = (lessonId) => Boolean(draft && ['draft', 'changes_requested'].includes(draft.status) &&
    draft.snapshot.lessons.some((lesson) => lesson.id === lessonId));
  fixture.snapshot = () => draft ? structuredClone(draft.snapshot) : null;
  return fixture;
}

module.exports = { createRevisionFixture };
