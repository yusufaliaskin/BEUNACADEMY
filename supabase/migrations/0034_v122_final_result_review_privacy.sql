-- Final result history keeps grading outcomes and explanations but never returns
-- answer keys (correct option flags, correctAnswer, matching/ordering payloads).
create or replace function public.api_final_result(p_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_attempt record;
  v_final record;
  q record;
  v_options jsonb;
  v_response jsonb;
  v_out jsonb;
  v_review jsonb := '[]'::jsonb;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into v_attempt from public.final_attempts where id = p_attempt and profile_id = v_uid;
  if v_attempt.id is null then raise exception 'ATTEMPT_NOT_FOUND'; end if;
  if v_attempt.status <> 'completed' then raise exception 'ATTEMPT_INCOMPLETE'; end if;
  select * into v_final from public.course_finals where id = v_attempt.final_id;

  for q in select * from public.final_questions where final_id = v_attempt.final_id order by position loop
    select coalesce(jsonb_agg(to_jsonb(o) order by o.position), '[]'::jsonb) into v_options
      from public.final_answer_options o where o.question_id = q.id;
    select response_json into v_response from public.final_answers where attempt_id = p_attempt and question_id = q.id;
    v_response := coalesce(v_response, '{}'::jsonb);
    v_out := public.api_score_question(q.type, q.points, v_response, v_options);
    v_review := v_review || jsonb_build_array(jsonb_build_object(
      'questionId', q.id,
      'type', q.type,
      'prompt', q.prompt,
      'points', q.points,
      'pointsAwarded', (v_out->>'awarded')::int,
      'isCorrect', (v_out->>'correct')::boolean,
      'response', v_response,
      'explanation', q.explanation
    ));
  end loop;

  return jsonb_build_object(
    'attemptId', v_attempt.id,
    'finalId', v_final.id,
    'courseId', v_attempt.course_id,
    'title', v_final.title,
    'score', v_attempt.score,
    'maxScore', v_attempt.max_score,
    'percent', v_attempt.percent,
    'passPercent', v_final.pass_percent,
    'passed', v_attempt.passed,
    'completedAt', v_attempt.completed_at,
    'review', v_review
  );
end; $$;

revoke all on function public.api_final_result(uuid) from public, anon;
grant execute on function public.api_final_result(uuid) to authenticated;
