-- Mobile additive security hardening 0018.
-- Answer key material must never be reachable from client roles;
-- quiz/final content is served by SECURITY DEFINER api_* RPCs only.

revoke select (payload_json) on public.questions from authenticated, anon;
revoke select (explanation) on public.final_questions from authenticated, anon;
