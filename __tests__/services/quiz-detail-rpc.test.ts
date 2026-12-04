import fs from 'node:fs';
import path from 'node:path';

const sql = fs.readFileSync(
  path.resolve(__dirname, '../../supabase/migrations/0031_v1211_quiz_detail_security.sql'),
  'utf8',
);

describe('api_quiz_detail security contract', () => {
  it('uses the joined course publish flag instead of a non-existent quizzes.published column', () => {
    expect(sql).toContain('c.published AS course_published');
    expect(sql).toContain('v_quiz.course_published');
    expect(sql).not.toContain('v_quiz.published');
  });

  it('does not return ordering options in their stored correct order', () => {
    expect(sql).toContain("q.type = 'ordering' THEN 0");
    expect(sql).toContain("md5(q.id || ':' || o.id)");
  });

  it('keeps enrollment and auth enforcement', () => {
    expect(sql).toContain('AUTH_REQUIRED');
    expect(sql).toContain('ENROLLMENT_REQUIRED');
    expect(sql).toContain('QUIZ_NOT_AVAILABLE');
  });
});
