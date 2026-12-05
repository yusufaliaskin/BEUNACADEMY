import fs from 'node:fs';
import path from 'node:path';

const sql = fs.readFileSync(
  path.resolve(__dirname, '../../supabase/migrations/0033_v1211_all_assessment_rpc_privacy.sql'),
  'utf8',
);

const finalResultSql = fs.readFileSync(
  path.resolve(__dirname, '../../supabase/migrations/0034_v122_final_result_review_privacy.sql'),
  'utf8',
);

describe('assessment RPC privacy contract', () => {
  it('defines internal safe payload and option helpers', () => {
    expect(sql).toContain('api_public_question_payload');
    expect(sql).toContain('api_public_quiz_options');
    expect(sql).toContain('api_public_final_options');
    expect(sql).toContain("when p_type in ('fill', 'image') then '[]'::jsonb");
    expect(sql).toContain("md5(value #>> '{}')");
  });

  it('uses the safe helpers in quiz start, practice, final detail and final start', () => {
    for (const fn of ['api_quiz_attempt_json', 'api_practice_start', 'api_final_detail', 'api_final_start']) {
      const start = sql.indexOf(`create or replace function public.${fn}`);
      expect(start).toBeGreaterThanOrEqual(0);
    }
    expect(sql.match(/api_public_question_payload/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(sql.match(/api_public_quiz_options/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(sql.match(/api_public_final_options/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it('revokes internal helpers from client roles', () => {
    expect(sql).toContain('revoke all on function public.api_public_question_payload');
    expect(sql).toContain('revoke all on function public.api_public_quiz_options');
    expect(sql).toContain('revoke all on function public.api_public_final_options');
  });

  it('never exposes answer flags', () => {
    expect(sql).not.toContain("'is_correct'");
    expect(sql).not.toContain('match_key');
  });

  it('keeps final history review free of answer keys', () => {
    expect(finalResultSql).toContain('create or replace function public.api_final_result');
    expect(finalResultSql).toContain("'questionId', q.id");
    expect(finalResultSql).toContain("'pointsAwarded'");
    expect(finalResultSql).not.toContain("'correctAnswer'");
    expect(finalResultSql).not.toContain("'options'");
    expect(finalResultSql).not.toContain("'payload'");
    expect(finalResultSql).not.toContain('match_key');
  });
});
