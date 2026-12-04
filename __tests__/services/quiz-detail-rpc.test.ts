import fs from 'node:fs';
import path from 'node:path';

const sql = fs.readFileSync(
  path.resolve(__dirname, '../../supabase/migrations/0032_v1211_answer_key_privacy.sql'),
  'utf8',
);

describe('api_quiz_detail security contract', () => {
  it('uses the joined course publish flag instead of a non-existent quizzes.published column', () => {
    expect(sql).toContain('c.published AS course_published');
    expect(sql).toContain('v_quiz.course_published');
    expect(sql).not.toContain('v_quiz.published');
  });

  it('does not return ordering or matching options in their stored correct order', () => {
    expect(sql).toContain("q.type IN ('ordering', 'matching')");
    expect(sql).toContain("md5(q.id || ':' || o.id)");
    expect(sql).toContain("md5(q.id || ':' || (value #>> '{}'))");
  });

  it('never returns fill or image options that can hold accepted answers', () => {
    expect(sql).toContain("q.type IN ('fill', 'image')");
    expect(sql).toContain("THEN '[]'::jsonb");
  });

  it('rebuilds payloads without correctness fields', () => {
    expect(sql).not.toContain('is_correct');
    expect(sql).not.toContain('match_key');
  });

  it('keeps enrollment and auth enforcement', () => {
    expect(sql).toContain('AUTH_REQUIRED');
    expect(sql).toContain('ENROLLMENT_REQUIRED');
    expect(sql).toContain('QUIZ_NOT_AVAILABLE');
  });
});
